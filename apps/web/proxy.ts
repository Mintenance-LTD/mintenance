import { SessionUnavailableError } from '@/lib/auth/session-read';
import { sessionUnavailableResponse } from '@/lib/auth/session-unavailable-response';
import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@mintenance/shared';
import { shouldSkipCors, addCorsHeaders } from '@/lib/cors';
import { securityMonitor } from '@/lib/security-monitor';
import {
  isPublicRoute,
  isRetiredContractorDirectoryPath,
} from './middleware/public-routes';
import { validateRequestBody } from './middleware/body-validation';
import {
  buildPublicCSP,
  buildAuthenticatedCSP,
  buildStrictReportOnlyCSP,
} from './middleware/csp';
import { is2025FeatureEnabled } from './middleware/feature-flags';
import {
  getClientIP,
  extractBearerToken,
  isValidJwtFormat,
  redirectToLogin,
} from './middleware/helpers';
import { getConfigManager, getConfigInitError } from './middleware/config';
import { validateCsrf, setCsrfCookie } from './middleware/csrf';
import { handleApiRateLimit } from './middleware/rate-limit';
import { verifySupabaseBearer } from '@/lib/auth/supabase-bearer';
import { isLiveWebSession } from '@/lib/auth/web-session-profile';
import { requireCronAuth } from '@/lib/cron-auth';
import {
  handleSupabaseAuth,
  verifyJwtToken,
  checkTokenBlacklist,
  enforceSessionTimeouts,
} from './middleware/auth';

// Mint Editorial is the default platform theme. When a visitor has no
// `mintenance-theme` cookie we (a) inject it into the *forwarded* request
// headers so every server component reads `mint-editorial` on the first
// render — no flash, no per-page changes — and (b) persist it on the
// response so subsequent requests are already settled. An explicit opt-out
// is stored as the literal value `default` (see /api/theme), so a present
// cookie is always honoured verbatim.
const THEME_COOKIE = 'mintenance-theme';
const DEFAULT_THEME = 'mint-editorial';
const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function injectDefaultThemeCookie(requestHeaders: Headers): void {
  const existing = requestHeaders.get('cookie');
  requestHeaders.set(
    'cookie',
    existing
      ? `${existing}; ${THEME_COOKIE}=${DEFAULT_THEME}`
      : `${THEME_COOKIE}=${DEFAULT_THEME}`
  );
}

function persistDefaultThemeCookie(response: NextResponse): void {
  response.cookies.set(THEME_COOKIE, DEFAULT_THEME, {
    path: '/',
    maxAge: THEME_COOKIE_MAX_AGE,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Stripe may append payment details after a bank redirect. Strip them
  // before rendering, recording analytics, or forwarding a login redirect.
  if (
    /^\/(?:homeowner|contractor)\/subscription(?:\/checkout)?\/?$/.test(
      pathname
    )
  ) {
    const url = new URL(request.url);
    const keys = [
      'clientSecret',
      'client_secret',
      'payment_intent_client_secret',
      'setup_intent_client_secret',
    ];
    if (keys.some((key) => url.searchParams.has(key))) {
      for (const key of keys) url.searchParams.delete(key);
      const clean = NextResponse.redirect(url, 303);
      clean.headers.set('Referrer-Policy', 'no-referrer');
      clean.headers.set('Cache-Control', 'private, no-store');
      return clean;
    }
  }

  // AUDIT FIX: Single isDevelopment declaration — was previously redefined 3 times
  const isDevelopment = process.env.NODE_ENV !== 'production';

  // Resolve once: is the theme already pinned by a cookie on this request?
  const themeCookiePresent = !!request.cookies.get(THEME_COOKIE);

  // Coming Soon mode: redirect all traffic to /coming-soon in production
  if (process.env.NEXT_PUBLIC_LAUNCH_MODE === 'coming-soon') {
    const allowed = ['/coming-soon', '/_next', '/favicon.ico', '/api/'];
    const isAllowed =
      allowed.some((p) => pathname.startsWith(p)) ||
      /\.(png|jpg|jpeg|svg|ico|css|js|woff2?)$/.test(pathname);
    if (!isAllowed) {
      return NextResponse.redirect(new URL('/coming-soon', request.url));
    }
    return NextResponse.next();
  }

  // Check if IP is auto-blocked by security monitor (DDoS / attack mitigation)
  const clientIP = getClientIP(request);
  if (securityMonitor.isIPBlocked(clientIP)) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  // The profile segment only supports UUIDs. Reject legacy category paths
  // before the page can stream a loading shell and turn its 404 into a 200.
  if (isRetiredContractorDirectoryPath(pathname)) {
    return new NextResponse('Contractor page not found', { status: 404 });
  }

  // Public route check MUST happen before ConfigManager so that login,
  // CSRF, session-status, and diag routes work even if config fails.
  if (isPublicRoute(pathname)) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-pathname', pathname);

    // SECURITY: Generate nonce for public routes too
    const publicNonce = crypto.randomUUID().replace(/-/g, '');
    requestHeaders.set('x-csp-nonce', publicNonce);

    // Default first-time visitors to Mint Editorial before the response
    // headers are captured by NextResponse.next().
    if (!themeCookiePresent) injectDefaultThemeCookie(requestHeaders);

    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });

    if (!themeCookiePresent) persistDefaultThemeCookie(response);

    if (!isDevelopment) {
      // Nonce consumed only when ENABLE_CSP_NONCE=true (see middleware/csp.ts).
      // Default behavior preserves 'unsafe-inline' without a nonce so
      // framework-injected hydration scripts keep working.
      response.headers.set(
        'Content-Security-Policy',
        buildPublicCSP(publicNonce, pathname)
      );
    }

    if (pathname === '/subscription/trial-return') {
      // The first cross-site GET omits Strict cookies. Do not clear the
      // session or rotate CSRF here. The page fetches CSRF after sign-in.
      response.headers.set('Referrer-Policy', 'no-referrer');
      response.headers.set('Cache-Control', 'private, no-store');
      return response;
    }

    // Generate or refresh CSRF token
    const csrfCookieName = isDevelopment ? 'csrf-token' : '__Host-csrf-token';
    const existingCsrf = request.cookies.get(csrfCookieName)?.value;
    const csrfToken = existingCsrf || crypto.randomUUID();
    response.cookies.set(csrfCookieName, csrfToken, {
      httpOnly: false, // SECURITY: Must be false for double-submit cookie pattern
      secure: !isDevelopment,
      sameSite: 'strict',
      path: '/',
      maxAge: 24 * 60 * 60,
    });

    return response;
  }

  // SECURITY: Validate request body size and content type for POST/PUT/PATCH requests
  const bodyValidationResponse = validateRequestBody(request);
  if (bodyValidationResponse) return bodyValidationResponse;

  // If configuration failed to load, fail closed for security (non-public routes only)
  const cfg = getConfigManager();
  if (!cfg) {
    logger.error(
      'Middleware: Configuration unavailable - rejecting request',
      undefined,
      { service: 'middleware', pathname, configError: getConfigInitError() }
    );
    return new NextResponse('Service Unavailable', { status: 503 });
  }

  // Skip middleware for static files only
  const isStaticFile =
    /\.(svg|png|jpg|jpeg|gif|webp|ico|css|js|woff|woff2|ttf|eot)$/i.test(
      pathname
    );
  if (pathname.startsWith('/_next') || isStaticFile) {
    return NextResponse.next();
  }

  // ============================================================================
  // CORS + RATE LIMITING FOR ALL API ROUTES (VULN-007 Security Fix)
  // ============================================================================
  if (pathname.startsWith('/api/')) {
    const rateLimitResult = await handleApiRateLimit(request, pathname);
    if (rateLimitResult.response) return rateLimitResult.response;
  }

  // ============================================================================
  // CRON ROUTES — authenticate with the cron secret, not a user session.
  //
  // 2026-06-11 P0: production Vercel crons authenticate with
  // `Authorization: Bearer ${CRON_SECRET}` — a shared secret, not a JWT —
  // so they failed `isValidJwtFormat` below, fell through to the cookie
  // session path, and were 401'd by redirectToLogin before ever reaching
  // the route. Result: ZERO successful production cron executions since
  // the cron_job_runs infra landed (2026-02-24) — verified live: the table
  // held no rows besides local test invocations, despite 30 schedules in
  // vercel.json (hourly escrow-auto-release, payment-reconciliation,
  // contractor payouts, PII/retention cleanup, all reminder campaigns...).
  //
  // Validate the cron credential HERE with the same requireCronAuth the
  // routes use (Bearer secret or HMAC x-cron-signature; fails closed when
  // no secret is configured). withCronHandler re-verifies inside the route
  // — all 30 /api/cron routes use it (verified 2026-06-11) — so this is
  // defense-in-depth, not a bypass. Rate limiting above still applies.
  // ============================================================================
  if (pathname.startsWith('/api/cron/')) {
    const cronAuthError = requireCronAuth(request);
    if (cronAuthError) return cronAuthError;
    return NextResponse.next();
  }

  // Mobile clients send Bearer token in Authorization header instead of cookies.
  //
  // 2026-05-27 whole-app review Critical #4: previously this branch
  // short-circuited the middleware on JWT-format match alone. The
  // signature + session-timeout + blacklist checks only fired inside
  // `withApiHandler` (via `verifyToken` → `getCurrentUser`), so a
  // stolen mobile token that had already aged past the absolute / idle
  // session timeout would still be accepted (`verifyToken` checks the
  // in-memory blacklist + `tokens_revoked_at` cutoff, but does NOT
  // check session timeouts — those only run in middleware for the
  // cookie path). Now we mirror the cookie path's middleware-level
  // gates so the bearer surface gets the same enforcement.
  const bearerToken = extractBearerToken(request);
  if (
    pathname.startsWith('/api/') &&
    isValidJwtFormat(bearerToken) &&
    bearerToken
  ) {
    // Signature check — same as cookie path.
    const webPayload = await verifyJwtToken(
      bearerToken,
      cfg,
      request,
      pathname
    );
    const bearerPayload =
      webPayload ?? (await verifySupabaseBearer(bearerToken));
    if (!bearerPayload) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    // Token blacklist (in-memory + Redis).
    const isBlacklisted = await checkTokenBlacklist(
      bearerToken,
      pathname,
      bearerPayload.sub
    );
    try {
      if (
        isBlacklisted ||
        (webPayload && !(await isLiveWebSession(webPayload)))
      ) {
        return NextResponse.json({ error: 'Token revoked' }, { status: 401 });
      }
    } catch (error) {
      if (error instanceof SessionUnavailableError)
        return sessionUnavailableResponse(error);
      throw error;
    }

    // Exp check.
    const now = Math.floor(Date.now() / 1000);
    if (bearerPayload.exp && bearerPayload.exp < now) {
      return NextResponse.json({ error: 'Token expired' }, { status: 401 });
    }

    // Session timeout — absolute + idle. Returns a NextResponse only
    // when enforcement fires; null means session is still valid.
    const timeoutResponse = await enforceSessionTimeouts(
      bearerPayload,
      bearerToken,
      request,
      pathname
    );
    if (timeoutResponse) return timeoutResponse;

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-pathname', pathname);
    const requestId = crypto.randomUUID();
    requestHeaders.set('x-request-id', requestId);
    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });
    if (!shouldSkipCors(pathname)) {
      return addCorsHeaders(response, request);
    }
    return response;
  }

  try {
    // Get JWT token from cookies
    const authCookieName = isDevelopment
      ? 'mintenance-auth'
      : '__Host-mintenance-auth';
    const token = request.cookies.get(authCookieName)?.value;

    // Also check for Supabase auth token (for E2E tests and Supabase-only auth)
    const supabaseRef =
      process.env.NEXT_PUBLIC_SUPABASE_URL?.match(
        /https:\/\/([^.]+)\.supabase\.co/
      )?.[1] || '';
    const supabaseAuthCookie = request.cookies.get(
      `sb-${supabaseRef}-auth-token`
    )?.value;

    if (!token && !supabaseAuthCookie) {
      return redirectToLogin(request);
    }

    // If only Supabase token exists, validate it using @supabase/ssr
    if (!token && supabaseAuthCookie) {
      return handleSupabaseAuth(request, pathname, isDevelopment);
    }

    // Verify the JWT token using shared auth package
    if (!token) {
      return redirectToLogin(request);
    }

    const jwtPayload = await verifyJwtToken(token, cfg, request, pathname);
    if (!jwtPayload) {
      return redirectToLogin(request);
    }

    // SECURITY: Check if token is blacklisted (e.g., after logout)
    const isBlacklisted = await checkTokenBlacklist(
      token,
      pathname,
      jwtPayload.sub
    );
    if (isBlacklisted || !(await isLiveWebSession(jwtPayload))) {
      return redirectToLogin(request);
    }

    // Check if token is expired (additional check)
    const now = Math.floor(Date.now() / 1000);
    if (jwtPayload.exp && jwtPayload.exp < now) {
      return redirectToLogin(request);
    }

    // VULN-009: Check session timeouts (Phase 3: hard enforcement mode)
    const timeoutResponse = await enforceSessionTimeouts(
      jwtPayload,
      token,
      request,
      pathname
    );
    if (timeoutResponse) return timeoutResponse;

    // Validate CSRF token for state-changing requests
    const csrfResponse = validateCsrf(request, isDevelopment, 'JWT auth path');
    if (csrfResponse) return csrfResponse;

    // Token is valid, add user info to the request headers
    const requestHeaders = new Headers(request.headers);
    if (jwtPayload.sub) requestHeaders.set('x-user-id', jwtPayload.sub);
    if (jwtPayload.email) requestHeaders.set('x-user-email', jwtPayload.email);
    if (jwtPayload.role) requestHeaders.set('x-user-role', jwtPayload.role);

    const requestId = crypto.randomUUID();
    requestHeaders.set('x-request-id', requestId);
    requestHeaders.set('x-pathname', pathname);

    // Generate CSP nonce for script security
    const nonce = crypto.randomUUID().replace(/-/g, '');
    requestHeaders.set('x-csp-nonce', nonce);

    // 2025 UI Feature Flag Logic
    const is2025Enabled = is2025FeatureEnabled(request);
    requestHeaders.set('x-ui-version', is2025Enabled ? '2025' : 'current');

    // Default authenticated users to Mint Editorial when they have not
    // explicitly chosen a theme — the cookie is injected into the forwarded
    // request so in-app layouts/server components render it on first paint.
    if (!themeCookiePresent) injectDefaultThemeCookie(requestHeaders);

    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });

    if (!themeCookiePresent) persistDefaultThemeCookie(response);

    setCsrfCookie(response, request, isDevelopment);

    // `nonce` is generated above (line ~211) and attached to
    // `x-csp-nonce` on the request headers — the root layout reads that
    // header to forward to inline scripts. The CSP builders wire the
    // same nonce into `script-src 'nonce-...'` only when
    // `ENABLE_CSP_NONCE=true`; otherwise legacy `'unsafe-inline'`-only
    // behavior is preserved (see middleware/csp.ts).
    response.headers.set(
      'Content-Security-Policy',
      buildAuthenticatedCSP(isDevelopment, nonce)
    );
    response.headers.set(
      'Content-Security-Policy-Report-Only',
      buildStrictReportOnlyCSP(isDevelopment, nonce)
    );

    // API versioning header for all /api/ routes
    if (pathname.startsWith('/api/')) {
      response.headers.set(
        'X-API-Version',
        process.env.API_VERSION || '2026-02-09'
      );
      response.headers.set('X-API-Deprecation', 'false');
    }

    return response;
  } catch (error) {
    if (error instanceof SessionUnavailableError) {
      return sessionUnavailableResponse(
        error,
        !pathname.startsWith('/api/') && request.method === 'GET'
      );
    }
    logger.error('JWT verification failed', error, {
      service: 'middleware',
      pathname: request.nextUrl.pathname,
    });
    return redirectToLogin(request);
  }
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder files
     *
     * NOTE: API routes are NOT excluded - middleware handles rate limiting and CORS for /api/*
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
