const ORIGIN = 'https://www.mintenance.co.uk';
// The hosted gateway strips /functions/v1 before invoking the function.
// Keep the external form for direct handler invocations, with exact boundaries.
const PREFIXES = ['/mobile-api-relay', '/functions/v1/mobile-api-relay'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Keep auth closed by default. These account-security operations still require
// verified beta membership here and the user's own authentication upstream.
const AUTHENTICATED_ROUTES = new Set([
  'POST /api/auth/post-signup-reconciliation',
  'POST /api/auth/reset-password',
  'GET /api/auth/mfa/status',
  'POST /api/auth/mfa/enroll/totp',
  'POST /api/auth/mfa/verify-enrollment',
  'POST /api/auth/mfa/disable',
]);
const PASSWORD_CHECK_PATH = '/api/auth/check-password-breach';
const PASSWORD_CHECK_WINDOW_MS = 60_000;
const MAX_PASSWORD_CHECKS_PER_WINDOW = 20;
const API_GROUPS = new Set([
  'appointments',
  'assessments',
  'bookings',
  'building-surveyor',
  'contractor',
  'contractors',
  'contracts',
  'disputes',
  'documents',
  'email',
  'escrow',
  'gdpr',
  'geocode-proxy',
  'geocoding',
  'homeowner',
  'jobs',
  'landlord',
  'messages',
  'notifications',
  'onboarding',
  'organizations',
  'payment',
  'payments',
  'phone-calls',
  'portfolio',
  'properties',
  'referrals',
  'report-conversation',
  'subscriptions',
  'support',
  'user',
  'users',
  'verification',
]);

export interface RelayDependencies {
  limitAuthToPasswordRollout?: boolean;
  bypassSecret: string;
  allowedUserIds: string[];
  verifyUser: (
    token: string,
    signal: AbortSignal
  ) => Promise<{
    id: string;
    confirmed: boolean;
    betaApproved?: boolean;
  } | null>;
  fetch: typeof fetch;
  timeoutMs?: number;
}

class TooLarge extends Error {}
async function boundedBytes(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
  signal: AbortSignal
) {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new TooLarge();
      chunks.push(value);
    }
    if (signal.aborted) throw new Error('Timeout');
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

const reply = (status: number, code: string, message: string) =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  });

/** Explicit beta membership adds a gate; upstream still enforces roles, revocation and ownership. */
export function createMobileRelay(deps: RelayDependencies) {
  const allowed = new Set(deps.allowedUserIds.map((id) => id.toLowerCase()));
  const configured =
    !!deps.bypassSecret &&
    allowed.size > 0 &&
    [...allowed].every((id) => UUID.test(id));
  let passwordCheckWindowEndsAt = 0;
  let passwordChecks = 0;

  // Project and route are fixed here. Only the broker may mint an approval.
  const authUrl = 'https://ukrjudtlvapiajkjbcrd.supabase.co';
  const resetPath = '/api/auth/reset-password';
  const decode = (bytes: Uint8Array) =>
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));

  async function passwordResponse(
    response: Response,
    signal: AbortSignal,
    reset: boolean
  ) {
    if (response.status === 429)
      return reply(429, 'RATE_LIMITED', 'Try again shortly');
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw Error();
    const data = decode(await boundedBytes(response.body, 8192, signal));
    if (response.status === 400) {
      const message = data?.error?.message;
      // Do not reflect input, recovery credentials or internal errors to callers.
      const safe = [
        'appeared in a data breach',
        'sequential characters',
        'too common',
        '72 UTF-8 bytes',
        'expired reset link',
        'invalid reset link',
      ].find(
        (text) =>
          typeof message === 'string' &&
          message.toLowerCase().includes(text.toLowerCase())
      );
      return reply(400, 'BAD_REQUEST', safe ?? 'Invalid password request');
    }
    if (response.status !== 200) throw Error();
    const init = { headers: { 'cache-control': 'no-store' } };
    if (reset && data?.success === true)
      return Response.json({ success: true }, init);
    if (reset || data?.checked !== true || typeof data.isBreached !== 'boolean')
      throw Error();
    if (data.isBreached)
      return Response.json(
        { checked: true, isBreached: data.isBreached },
        init
      );
    if (
      data.authUrl === authUrl &&
      data.mode === 'compatibility' &&
      data.ticket === undefined
    )
      return Response.json(
        { checked: true, isBreached: false, authUrl, mode: 'compatibility' },
        init
      );
    if (
      data.mode !== undefined ||
      data.authUrl !== authUrl ||
      typeof data.ticket !== 'string' ||
      !/^Mw1![a-f0-9]{64}$/.test(data.ticket)
    )
      throw Error();
    return Response.json(
      { checked: true, isBreached: false, authUrl, ticket: data.ticket },
      init
    );
  }

  // Older binaries send just a password. Keep the existing local range lookup
  // so these requests never send plaintext to a different endpoint.
  async function legacyProbe(
    bytes: Uint8Array<ArrayBuffer>,
    signal: AbortSignal
  ) {
    const fetchRange = deps.fetch;
    const unavailable = () =>
      reply(503, 'CHECK_UNAVAILABLE', 'Please try again shortly');
    const decode = (b: Uint8Array) =>
      new TextDecoder('utf-8', { fatal: true }).decode(b);
    try {
      // SHA-1 here is only for the Pwned Passwords range protocol.
      const digest = await crypto.subtle.digest('SHA-1', bytes);
      const hex = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0')
      )
        .join('')
        .toUpperCase();
      const result = await fetchRange(
        'https://api.pwnedpasswords.com/range/' + hex.slice(0, 5),
        {
          headers: {
            'Add-Padding': 'true',
            'User-Agent': 'Mintenance-Security-Check',
          },
          redirect: 'error',
          cache: 'no-store',
          signal,
        }
      );
      if (result.status !== 200 || result.redirected) {
        void result.body?.cancel().catch(() => undefined);
        return unavailable();
      }
      const rows = decode(await boundedBytes(result.body, 512000, signal))
        .trim()
        .split(/\r?\n/);
      const seen = new Set<string>();
      let valid = false,
        occurrences = 0;
      if (rows.length < 800) return unavailable();
      for (const row of rows) {
        if (!/^[A-F0-9]{35}:\d{1,12}$/i.test(row)) return unavailable();
        const suffix = row.slice(0, 35).toUpperCase();
        if (seen.has(suffix)) return unavailable();
        seen.add(suffix);
        const count = Number(row.slice(36));
        if (count > 0) valid = true;
        if (suffix === hex.slice(5)) occurrences = count;
      }
      if (!valid || signal.aborted) return unavailable();
      return Response.json(
        {
          checked: true,
          isBreached: occurrences > 0,
          occurrences: occurrences || null,
        },
        {
          headers: {
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
        }
      );
    } catch {
      return unavailable();
    } finally {
      bytes.fill(0);
    }
  }

  async function checkSignupPassword(request: Request) {
    if (request.method !== 'POST')
      return reply(405, 'METHOD_NOT_ALLOWED', 'Use POST');
    if (
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
        request.headers.get('content-type') ?? ''
      )
    ) {
      return reply(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use JSON');
    }
    const now = Date.now();
    if (now >= passwordCheckWindowEndsAt) {
      passwordCheckWindowEndsAt = now + PASSWORD_CHECK_WINDOW_MS;
      passwordChecks = 0;
    }
    if (passwordChecks >= MAX_PASSWORD_CHECKS_PER_WINDOW) {
      return reply(429, 'RATE_LIMITED', 'Try again shortly');
    }
    passwordChecks++;

    const signal = AbortSignal.timeout(deps.timeoutMs ?? 12000);
    let value;
    try {
      value = decode(await boundedBytes(request.body, 4096, signal));
      if (
        !value ||
        Object.keys(value).some(
          (k) => !['password', 'signupEmail'].includes(k)
        ) ||
        typeof value.password !== 'string' ||
        !value.password.length ||
        value.password.length > 128 ||
        ('signupEmail' in value &&
          (typeof value.signupEmail !== 'string' ||
            !value.signupEmail.trim() ||
            value.signupEmail.length > 320))
      )
        throw Error();
    } catch (error) {
      if (error instanceof TooLarge)
        return reply(413, 'BODY_TOO_LARGE', 'Request is too large');
      return reply(400, 'INVALID_JSON', 'Invalid password check request');
    }

    try {
      const bytes = new TextEncoder().encode(value.password);
      if (
        bytes.length > 72 ||
        bytes.includes(0) ||
        new TextDecoder().decode(bytes) !== value.password
      )
        return reply(400, 'INVALID_INPUT', 'Enter a valid password');
      if (!('signupEmail' in value)) return await legacyProbe(bytes, signal);
      bytes.fill(0);
      const response = await deps.fetch(ORIGIN + PASSWORD_CHECK_PATH, {
        method: 'POST',
        signal,
        redirect: 'error',
        body: JSON.stringify(value),
        headers: {
          'content-type': 'application/json',
          'x-vercel-protection-bypass': deps.bypassSecret,
        },
      });
      return await passwordResponse(response, signal, false);
    } catch {
      return reply(
        503,
        'PASSWORD_CHECK_UNAVAILABLE',
        'Password security check is unavailable'
      );
    }
  }

  return async (request: Request): Promise<Response> => {
    if (!configured)
      return reply(503, 'BETA_API_UNAVAILABLE', 'Beta API is not configured');
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      return reply(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
    }
    const incoming = new URL(request.url);
    const prefix = PREFIXES.find((value) =>
      incoming.pathname.startsWith(`${value}/api/`)
    );
    const path = prefix ? incoming.pathname.slice(prefix.length) : '';
    if (prefix && path === PASSWORD_CHECK_PATH && !incoming.search) {
      return checkSignupPassword(request);
    }
    // Reject encoded path separators, dot traversal, normalization tricks and non-API destinations.
    if (
      !prefix ||
      (path === resetPath && incoming.search) ||
      !/^\/api\/[A-Za-z0-9_/-]+$/.test(path) ||
      path.includes('//') ||
      (!API_GROUPS.has(path.split('/')[2]) &&
        ((deps.limitAuthToPasswordRollout && path !== resetPath) ||
          !AUTHENTICATED_ROUTES.has(`${request.method} ${path}`))) ||
      (path.split('/')[2] === 'building-surveyor' &&
        path !== '/api/building-surveyor/assess') ||
      incoming.search.length > 4096
    ) {
      return reply(
        403,
        'ROUTE_NOT_ALLOWED',
        'This route is not available through the beta API'
      );
    }
    const authorization = request.headers.get('authorization');
    if (
      !authorization ||
      !/^Bearer [A-Za-z0-9._-]{1,8192}$/.test(authorization)
    ) {
      return reply(401, 'AUTH_REQUIRED', 'Sign in to continue');
    }
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<Response>((resolve) => {
      timer = setTimeout(() => {
        abort.abort();
        resolve(reply(504, 'BETA_API_TIMEOUT', 'Beta API timed out'));
      }, deps.timeoutMs ?? 25000);
    });
    const run = async () => {
      try {
        const user = await deps.verifyUser(
          authorization.slice(7),
          abort.signal
        );
        if (abort.signal.aborted) throw new Error('Timeout');
        if (!user)
          return reply(401, 'INVALID_TOKEN', 'Invalid or expired session');
        if (
          !user.confirmed ||
          !(user.betaApproved ?? allowed.has(user.id.toLowerCase()))
        ) {
          return reply(
            403,
            'BETA_ACCESS_REQUIRED',
            'This account is not approved for the mobile beta'
          );
        }
        const reset = path === resetPath;
        let body = await boundedBytes(
          request.body,
          reset ? 16384 : 8 * 1024 * 1024,
          abort.signal
        );
        if (reset) {
          try {
            if (
              !/^application\/json(?:\s*;|$)/i.test(
                request.headers.get('content-type') ?? ''
              )
            )
              throw Error();
            const input = decode(body);
            if (
              input.accessToken !== authorization.slice(7) ||
              typeof input.password !== 'string' ||
              typeof input.refreshToken !== 'string' ||
              Object.keys(input).length !== 3
            )
              throw Error();
            body = new TextEncoder().encode(JSON.stringify(input));
          } catch {
            return reply(400, 'BAD_REQUEST', 'Invalid reset request');
          }
        }
        // Never forward cookies, caller bypasses, internal identity, host, forwarding or cron headers.
        const headers = new Headers({
          authorization,
          accept: 'application/json',
          'x-vercel-protection-bypass': deps.bypassSecret,
        });
        const contentType = request.headers.get('content-type');
        if (reset) headers.set('content-type', 'application/json');
        else if (contentType) headers.set('content-type', contentType);
        const idempotency = request.headers.get('idempotency-key');
        if (!reset && idempotency && /^[A-Za-z0-9_-]{1,128}$/.test(idempotency))
          headers.set('idempotency-key', idempotency);
        const upstream = await deps.fetch(
          `${ORIGIN}${path}${incoming.search}`,
          {
            method: request.method,
            headers,
            redirect: 'manual',
            signal: abort.signal,
            ...(request.method !== 'GET' && body.length ? { body } : {}),
          }
        );
        if (reset) return await passwordResponse(upstream, abort.signal, true);
        const type = upstream.headers.get('content-type') ?? '';
        if (
          (upstream.status >= 300 && upstream.status < 400) ||
          type.includes('text/html')
        ) {
          void upstream.body?.cancel().catch(() => undefined);
          return reply(
            503,
            'BETA_API_UNAVAILABLE',
            'Beta API access is unavailable'
          );
        }
        const bytes = await boundedBytes(
          upstream.body,
          16 * 1024 * 1024,
          abort.signal
        );
        if (
          [401, 403].includes(upstream.status) &&
          type.includes('application/json')
        ) {
          const data = JSON.parse(new TextDecoder().decode(bytes));
          if (
            data?.message === 'Protected by Vercel Authentication' ||
            data?.error?.message === 'Protected deployment'
          ) {
            return reply(
              503,
              'BETA_API_UNAVAILABLE',
              'Beta API access is unavailable'
            );
          }
        }
        // No Set-Cookie, Location or upstream debug headers can escape the relay.
        return new Response(upstream.status === 204 ? null : bytes, {
          status: upstream.status,
          headers: {
            'content-type': type || 'application/octet-stream',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
        });
      } catch (error) {
        return reply(
          error instanceof TooLarge ? 413 : 503,
          'BETA_API_UNAVAILABLE',
          'Beta API request could not be completed'
        );
      }
    };
    try {
      return await Promise.race([run(), deadline]);
    } finally {
      clearTimeout(timer!);
      abort.abort();
    }
  };
}
