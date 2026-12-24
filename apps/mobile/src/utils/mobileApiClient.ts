/**
 * Mobile API Client Helper
 *
 * Creates a configured API client instance for mobile app with automatic
 * authentication token handling.
 */

import {
  ApiClient,
  RequestOptions,
  IApiError,
  responseAccessError,
} from '@mintenance/api-client';
import { supabase } from '../config/supabase';
import { logger } from './logger';
import {
  currentLease,
  checkLease,
  type OutboxLease,
} from '../services/offline/outboxSession';
import { decodeJWTPayload } from '../services/auth/jwt';

/**
 * Resolve the API base URL the mobile client targets.
 *
 * 2026-04-30 audit (P0-6): production builds must NEVER fall back to
 * `http://localhost:3000` — that's unreachable from a real phone and
 * surfaces as generic "network error" UX. We keep the localhost fallback
 * for `__DEV__` builds (Expo simulator workflow) and fail loudly for any
 * production/staging build that ships without the env wired.
 */
function resolveApiBaseUrl(): string {
  const gateway = process.env.EXPO_PUBLIC_MOBILE_API_GATEWAY_URL;
  if (gateway) {
    const expected = `${process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '')}/functions/v1/mobile-api-relay`;
    if (gateway !== expected || !gateway.startsWith('https://')) {
      throw new Error('Invalid mobile beta API gateway configuration');
    }
    return gateway;
  }
  const fromEnv =
    process.env.EXPO_PUBLIC_API_URL ?? process.env.EXPO_PUBLIC_API_BASE_URL;

  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv;
  }

  const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
  if (isDev) {
    logger.warn(
      '[CONFIG] EXPO_PUBLIC_API_URL not set; falling back to http://localhost:3000 for development. Set EXPO_PUBLIC_API_URL in eas.json profiles before building staging/production.'
    );
    return 'http://localhost:3000';
  }

  // Production / staging build with no API URL configured: emit a hard
  // error to Sentry so it shows up in release health dashboards. Returning
  // an obviously-invalid URL means every request will fail fast with a
  // clear error rather than silently hitting localhost.
  logger.error(
    '[CONFIG] EXPO_PUBLIC_API_URL / EXPO_PUBLIC_API_BASE_URL is not set in a non-DEV build. The mobile app cannot reach the backend — fix the EAS profile.',
    new Error('Missing mobile API base URL')
  );
  return 'about:blank-missing-api-url';
}

export const API_BASE_URL = resolveApiBaseUrl();

// Session restoration can wait on an auth lock while connectivity changes.
// Bound that wait before entering the HTTP client, whose timeout starts later.
function getAuthTokenWithDeadline(
  signal?: AbortSignal
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let settled = false;
    const finish = (error?: Error, token?: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      controller.abort();
      if (error) reject(error);
      else resolve(token ?? null);
    };
    const cancel = () => finish(new Error('Request cancelled'));
    const timer = setTimeout(
      () =>
        finish(new Error('Session check timed out. Reconnect and try again.')),
      30000
    );
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) {
      cancel();
      return;
    }
    getAuthToken(controller.signal).then(
      (token) => finish(undefined, token),
      (error: unknown) =>
        finish(
          error instanceof Error ? error : new Error('Session check failed')
        )
    );
  });
}

/**
 * Get authentication token from Supabase session.
 * Falls back to SecureStore if the Supabase client session is null
 * (common after app restart before restoreSession completes).
 */
async function getAuthToken(signal?: AbortSignal): Promise<string | null> {
  if (signal?.aborted) return null;

  // Primary: get token from Supabase client session
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (signal?.aborted) return null;
    if (session?.access_token) {
      return session.access_token;
    }
  } catch (e) {
    if (!signal?.aborted) {
      logger.warn('[AUTH] getSession() failed', e);
    }
  }

  if (signal?.aborted) return null;

  // Fallback 1: force a fresh session via getUser() (triggers auto-refresh)
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (signal?.aborted) return null;
    if (user) {
      // getUser succeeded — session was refreshed, get it now
      const {
        data: { session: refreshedSession },
      } = await supabase.auth.getSession();
      if (signal?.aborted) return null;
      if (refreshedSession?.access_token) {
        logger.info(
          '[AUTH] getAuthToken: recovered token via getUser() refresh'
        );
        return refreshedSession.access_token;
      }
    }
  } catch {
    // getUser may fail if no session at all
  }

  if (signal?.aborted) return null;

  // Fallback 2: load from SecureStore (app restart before restoreSession completes)
  try {
    const SecureStore = await import('expo-secure-store');
    if (signal?.aborted) return null;
    const sessionJson = await SecureStore.getItemAsync('mintenance_session');
    if (signal?.aborted) return null;
    if (sessionJson) {
      const persisted = JSON.parse(sessionJson);
      if (persisted?.access_token && persisted?.refresh_token) {
        const { data, error: restoreError } = await supabase.auth.setSession({
          access_token: persisted.access_token,
          refresh_token: persisted.refresh_token,
        });
        if (restoreError) {
          logger.warn(
            '[AUTH] getAuthToken: SecureStore session restore failed',
            restoreError
          );
          return null;
        }
        logger.info('[AUTH] getAuthToken: restored from SecureStore');
        return data?.session?.access_token ?? null;
      }
    }
  } catch {
    // SecureStore may not be available in all environments
  }

  if (!signal?.aborted) {
    logger.warn('[AUTH] getAuthToken: no token available from any source');
  }
  return null;
}

/**
 * Mobile API Client instance with automatic auth token handling
 */
class MobileApiClient extends ApiClient {
  private isRefreshing = false;
  private refreshQueue: {
    resolve: (token: string) => void;
    reject: (error: unknown) => void;
  }[] = [];

  constructor() {
    super({
      baseURL: API_BASE_URL,
      timeout: 30000,
      // React Query owns retries. Nested retries multiplied one failed read
      // into up to sixteen HTTP attempts and also replayed mutations.
      retries: 0,
      retryDelay: 1000,
    });
  }

  private assertOwner(
    lease: OutboxLease | null,
    expected: string,
    token: string | null
  ) {
    checkLease(lease);
    if (
      lease.owner !== expected ||
      !token ||
      decodeJWTPayload(token)?.sub !== expected
    )
      throw new Error('Your sign-in changed. Please try the action again.');
  }

  protected async request<T>(
    url: string,
    requestOptions: RequestOptions & { expectedUserId?: string } = {}
  ): Promise<T> {
    this.assertTrustedUrl(url);
    const { expectedUserId, ...options } = requestOptions;
    const lease = currentLease();
    if (expectedUserId) {
      checkLease(lease);
      options.signal = lease.signal;
      options.retries = 0;
    }
    const token = await getAuthTokenWithDeadline(options.signal ?? undefined);
    if (expectedUserId) this.assertOwner(lease, expectedUserId, token);

    const headers = {
      ...options.headers,
      ...(token && { Authorization: `Bearer ${token}` }),
    };

    try {
      return await super.request<T>(url, { ...options, headers });
    } catch (error) {
      const apiError = error as IApiError;
      if (apiError.statusCode === 401) {
        // Wait for token refresh (queued if another refresh is in progress)
        const newToken = await this.refreshForRequest(token);
        if (expectedUserId) this.assertOwner(lease, expectedUserId, newToken);
        const retryHeaders = {
          ...options.headers,
          Authorization: `Bearer ${newToken}`,
        };
        try {
          return await super.request<T>(url, {
            ...options,
            headers: retryHeaders,
          });
        } catch (retryError) {
          // Refresh cannot renew an absolute session timeout or revocation.
          // Leave the protected navigation instead of stranding every screen.
          if ((retryError as IApiError).statusCode === 401) {
            await this.signOutIfCurrent(newToken, token);
          }
          throw retryError;
        }
      }
      throw error;
    }
  }

  /** Do not attach the user's bearer token to arbitrary absolute URLs. */
  private assertTrustedUrl(url: string): void {
    if (!url.startsWith('/') || url.startsWith('//') || url.includes('\\')) {
      throw new Error('API requests must use a relative path');
    }
  }

  private async signOutIfCurrent(
    rejectedToken: string,
    requestToken: string | null
  ): Promise<void> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (
      session &&
      (session.access_token === rejectedToken ||
        session.access_token === requestToken)
    ) {
      await supabase.auth.signOut({ scope: 'local' });
    }
  }

  // This comparison only restricts retries; the server still authenticates JWTs.
  // An old request must never be replayed with another account's credentials.
  private assertSameRequestAccount(
    original: string | null,
    next: string | null
  ): void {
    const before = original ? decodeJWTPayload(original) : null;
    const after = next ? decodeJWTPayload(next) : null;
    if (
      typeof before?.sub !== 'string' ||
      !before.sub ||
      before.sub !== after?.sub ||
      (before.session_id !== undefined &&
        before.session_id !== after?.session_id)
    ) {
      throw new Error('Your sign-in changed. Please try the action again.');
    }
  }

  private async refreshForRequest(original: string | null): Promise<string> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    this.assertSameRequestAccount(original, session?.access_token ?? null);
    const refreshed = await this.waitForTokenRefresh(original);
    this.assertSameRequestAccount(original, refreshed);
    // Sign-out/account changes can also happen while the shared refresh waits.
    const {
      data: { session: current },
    } = await supabase.auth.getSession();
    this.assertSameRequestAccount(original, current?.access_token ?? null);
    return refreshed;
  }

  /**
   * Queue-based token refresh: if a refresh is already in progress, subsequent
   * callers wait for the same refresh to complete instead of triggering a new one.
   */
  private waitForTokenRefresh(requestToken: string | null): Promise<string> {
    if (this.isRefreshing) {
      return new Promise<string>((resolve, reject) => {
        this.refreshQueue.push({ resolve, reject });
      });
    }

    this.isRefreshing = true;
    return this.performTokenRefresh(requestToken);
  }

  private async performTokenRefresh(
    requestToken: string | null
  ): Promise<string> {
    try {
      const {
        data: { session: originalSession },
      } = await supabase.auth.getSession();
      this.assertSameRequestAccount(
        requestToken,
        originalSession?.access_token ?? null
      );
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data.session) {
        // A timeout, network failure, rate limit or Auth outage does not revoke a session.
        const terminal =
          !error ||
          [
            'refresh_token_not_found',
            'refresh_token_already_used',
            'session_not_found',
            'session_expired',
            'user_banned',
            'user_not_found',
          ].includes(error.code ?? '');
        if (terminal && originalSession)
          await this.signOutIfCurrent(originalSession.access_token, null);
        logger.warn(
          terminal
            ? 'Session expired'
            : 'Session refresh unavailable; keeping sign-in'
        );
        const refreshError = error || new Error('Session expired');
        this.refreshQueue.forEach(({ reject }) => reject(refreshError));
        this.refreshQueue = [];
        throw refreshError;
      }

      const newToken = data.session.access_token;
      this.refreshQueue.forEach(({ resolve }) => resolve(newToken));
      this.refreshQueue = [];
      return newToken;
    } catch (refreshError) {
      logger.error('Token refresh failed', refreshError);
      this.refreshQueue.forEach(({ reject }) => reject(refreshError));
      this.refreshQueue = [];
      throw refreshError;
    } finally {
      this.isRefreshing = false;
    }
  }

  /**
   * POST with FormData (for file uploads).
   *
   * AUDIT_PUNCH_LIST P1 #10 (B3-P1-1) — was bypassing the 401 retry
   * path used by `request()` (GET/POST/PUT/PATCH/DELETE), so any
   * photo/video upload that hit a stale-but-refreshable token would
   * fail outright instead of silently re-authing. Now mirrors the
   * same wait-for-refresh queue: retry once with the freshly-minted
   * access token before surfacing the upload error to the caller.
   */
  async postFormData<T>(
    url: string,
    formData: FormData,
    timeoutMs?: number
  ): Promise<T> {
    this.assertTrustedUrl(url);
    const fullUrl = `${API_BASE_URL}${url}`;

    const lease = currentLease();
    const doRequest = async (token: string | null): Promise<Response> => {
      if (lease) this.assertOwner(lease, lease.owner, token);
      const controller = new AbortController();
      const cancel = () => controller.abort();
      lease?.signal.addEventListener('abort', cancel);
      const timer = timeoutMs
        ? setTimeout(() => controller.abort(), timeoutMs)
        : undefined;
      try {
        const response = await fetch(fullUrl, {
          method: 'POST',
          headers: {
            ...(token && { Authorization: `Bearer ${token}` }),
          },
          body: formData,
          signal: controller?.signal,
          redirect: 'manual',
        });
        const accessError = responseAccessError(response);
        if (accessError) throw accessError;
        if (response.status === 401 || response.status === 403) {
          const body = await response
            .clone()
            .json()
            .catch(() => undefined);
          const gateError = responseAccessError(response, body);
          if (gateError) throw gateError;
        }
        return response;
      } finally {
        if (timer) clearTimeout(timer);
        lease?.signal.removeEventListener('abort', cancel);
      }
    };

    const initialToken = await getAuthTokenWithDeadline(lease?.signal);
    let response = await doRequest(initialToken);

    if (response.status === 401) {
      // Mirror request()'s behaviour: wait for the queued refresh, retry once.
      const newToken = await this.refreshForRequest(initialToken);
      response = await doRequest(newToken);
      if (response.status === 401) {
        await this.signOutIfCurrent(newToken, initialToken);
      }
    }

    if (!response.ok) {
      let message = `Upload failed: ${response.status}`;
      try {
        const body = await response.json();
        const detail =
          typeof body.error === 'string'
            ? body.error
            : (body.error?.message ?? body.message);
        if (response.status < 500 && typeof detail === 'string')
          message = detail;
      } catch {
        /* Non-JSON gateway response: keep the status fallback. */
      }
      throw Object.assign(new Error(message), { statusCode: response.status });
    }
    return response.json();
  }

  /**
   * GET request with auto auth
   */
  async get<T>(url: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(url, { ...options, method: 'GET' });
  }

  /**
   * POST request with auto auth
   */
  async post<T>(
    url: string,
    data?: unknown,
    options?: RequestOptions & { expectedUserId?: string }
  ): Promise<T> {
    return this.request<T>(url, {
      ...options,
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  /**
   * PUT request with auto auth
   */
  async put<T>(
    url: string,
    data?: unknown,
    options?: RequestOptions & { expectedUserId?: string }
  ): Promise<T> {
    return this.request<T>(url, {
      ...options,
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  /**
   * PATCH request with auto auth
   */
  async patch<T>(
    url: string,
    data?: unknown,
    options?: RequestOptions
  ): Promise<T> {
    return this.request<T>(url, {
      ...options,
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  /**
   * DELETE request with auto auth
   */
  async delete<T>(url: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(url, { ...options, method: 'DELETE' });
  }
}

/**
 * Default mobile API client instance
 */
export const mobileApiClient = new MobileApiClient();
