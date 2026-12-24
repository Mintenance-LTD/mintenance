/**
 * Tests for the REAL mobile API client (apps/mobile/src/utils/mobileApiClient.ts).
 *
 * This suite exercises the unit under test directly — it does NOT mock
 * `@mintenance/api-client` (the base ApiClient). The only things mocked are
 * external collaborators:
 *   - global.fetch        (HTTP transport — resolve ok / non-ok / reject)
 *   - config/supabase     (auth: getSession / getUser / setSession / refreshSession / signOut)
 *   - utils/logger        (silence + assert config-error paths)
 *   - expo-secure-store   (SecureStore fallback in getAuthToken)
 *
 * Coverage targets every branch in mobileApiClient.ts:
 *   - resolveApiBaseUrl(): env set / __DEV__ fallback / prod fail-loud
 *   - getAuthToken(): session hit / getUser refresh fallback / SecureStore fallback / no token
 *   - request(): auth header injection, success, 401 -> refresh -> retry, non-401 rethrow
 *   - GET/POST/PUT/PATCH/DELETE: method + body wiring
 *   - postFormData(): url building, 401 retry, !ok throw, json parse
 *   - waitForTokenRefresh / performTokenRefresh: queue, success, failure (signOut), reject queue
 */

// ---------------------------------------------------------------------------
// Mock externals BEFORE importing the unit under test.
// ---------------------------------------------------------------------------

const mockSupabaseAuth = {
  getSession: jest.fn(),
  getUser: jest.fn(),
  setSession: jest.fn(),
  refreshSession: jest.fn(),
  signOut: jest.fn(),
};

// Override the moduleNameMapper-provided manual mock with a fully
// controllable auth surface. A jest.mock factory takes precedence.
jest.mock('../../config/supabase', () => ({
  supabase: { auth: mockSupabaseAuth },
}));

const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};
jest.mock('../logger', () => ({ logger: mockLogger }));

// SecureStore is dynamically imported inside getAuthToken().
const mockGetItemAsync = jest.fn();
jest.mock('expo-secure-store', () => ({
  getItemAsync: (...args: unknown[]) => mockGetItemAsync(...args),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface FakeResponseInit {
  ok?: boolean;
  status?: number;
  statusText?: string;
  contentType?: string | null;
  jsonBody?: unknown;
  textBody?: string;
  jsonThrows?: boolean;
}

function makeResponse(init: FakeResponseInit = {}): Response {
  const status = init.status ?? 200;
  const ok = init.ok ?? (status >= 200 && status < 300);
  const contentType =
    init.contentType === undefined ? 'application/json' : init.contentType;
  return {
    ok,
    clone: () => makeResponse(init),
    status,
    statusText: init.statusText ?? '',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? contentType : null,
    },
    json: jest.fn(async () => {
      if (init.jsonThrows) throw new Error('invalid json');
      return init.jsonBody ?? {};
    }),
    text: jest.fn(async () => init.textBody ?? ''),
  } as unknown as Response;
}

function accountToken(
  label: string,
  account = 'account-a',
  session = 'session-a'
): string {
  return (
    'header.' +
    Buffer.from(
      JSON.stringify({ sub: account, session_id: session, label })
    ).toString('base64url') +
    '.signature'
  );
}
const PRIMARY_TOKEN = accountToken('primary');
const REFRESHED_TOKEN = accountToken('refreshed');
const QUEUED_TOKEN = accountToken('queued');

function sessionWith(token: string | null) {
  return {
    data: { session: token ? { access_token: token } : null },
    error: null,
  };
}

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  // Default: authenticated via primary getSession path.
  mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(PRIMARY_TOKEN));
  mockSupabaseAuth.getUser.mockResolvedValue({
    data: { user: null },
    error: null,
  });
  mockSupabaseAuth.refreshSession.mockResolvedValue({
    data: { session: { access_token: REFRESHED_TOKEN } },
    error: null,
  });
  mockSupabaseAuth.setSession.mockResolvedValue({ error: null });
  mockSupabaseAuth.signOut.mockResolvedValue({ error: null });
  mockGetItemAsync.mockResolvedValue(null);
  (global as { fetch?: unknown }).fetch = jest.fn();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

// Late-bound handle to the freshly imported singleton, set per-suite via importFresh.
function importFresh() {
  let mod: typeof import('../mobileApiClient');
  jest.isolateModules(() => {
    // Jest isolates the module only when it is loaded inside this callback.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('../mobileApiClient');
  });
  // @ts-expect-error assigned within isolateModules synchronously
  return mod as typeof import('../mobileApiClient');
}

// ===========================================================================
// resolveApiBaseUrl() / API_BASE_URL — runs at module import time.
// ===========================================================================
describe('resolveApiBaseUrl / API_BASE_URL', () => {
  it('uses only the configured Supabase project relay when explicitly enabled', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.EXPO_PUBLIC_MOBILE_API_GATEWAY_URL =
      'https://example.supabase.co/functions/v1/mobile-api-relay';
    process.env.EXPO_PUBLIC_API_URL = 'https://www.mintenance.co.uk';
    expect(importFresh().API_BASE_URL).toBe(
      process.env.EXPO_PUBLIC_MOBILE_API_GATEWAY_URL
    );
  });

  it.each([
    'https://evil.example',
    'https://other.supabase.co/functions/v1/mobile-api-relay',
    'https://example.supabase.co/functions/v1/mobile-api-relay?bypass=secret',
  ])('rejects a mismatched relay URL %s', (gateway) => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.EXPO_PUBLIC_MOBILE_API_GATEWAY_URL = gateway;
    expect(importFresh).toThrow(
      'Invalid mobile beta API gateway configuration'
    );
  });
  it('uses EXPO_PUBLIC_API_URL when set', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com';
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    const mod = importFresh();
    expect(mod.API_BASE_URL).toBe('https://api.example.com');
  });

  it('falls back to EXPO_PUBLIC_API_BASE_URL when API_URL is absent', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://fallback.example.com';
    const mod = importFresh();
    expect(mod.API_BASE_URL).toBe('https://fallback.example.com');
  });

  it('falls back to localhost in __DEV__ and warns when no env is set', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    (global as { __DEV__?: boolean }).__DEV__ = true;
    const mod = importFresh();
    expect(mod.API_BASE_URL).toBe('http://localhost:3000');
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('falling back to http://localhost:3000')
    );
  });

  it('treats whitespace-only env value as unset (dev fallback)', () => {
    process.env.EXPO_PUBLIC_API_URL = '   ';
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    (global as { __DEV__?: boolean }).__DEV__ = true;
    const mod = importFresh();
    expect(mod.API_BASE_URL).toBe('http://localhost:3000');
  });

  it('fails loudly (about:blank) in a non-DEV build with no env', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    const prevDev = (global as { __DEV__?: boolean }).__DEV__;
    (global as { __DEV__?: boolean }).__DEV__ = false;
    try {
      const mod = importFresh();
      expect(mod.API_BASE_URL).toBe('about:blank-missing-api-url');
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('not set in a non-DEV build'),
        expect.any(Error)
      );
    } finally {
      (global as { __DEV__?: boolean }).__DEV__ = prevDev;
    }
  });
});

// ===========================================================================
// getAuthToken() — exercised indirectly through request().
// API_BASE_URL fixed to a real https origin for these so URL building works.
// ===========================================================================
describe('getAuthToken (via request auth header injection)', () => {
  let client: typeof import('../mobileApiClient').mobileApiClient;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    client = importFresh().mobileApiClient;
  });

  function lastFetchHeaders(): Record<string, string> {
    const call = (global.fetch as jest.Mock).mock.calls.at(-1);
    return call[1].headers as Record<string, string>;
  }

  it('injects Bearer token from primary getSession', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: { ok: 1 } })
    );
    const res = await client.get('/me');
    expect(res).toEqual({ ok: 1 });
    expect(lastFetchHeaders().Authorization).toBe('Bearer ' + PRIMARY_TOKEN);
    // URL building: relative path appended to base.
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe(
      'https://api.test/me'
    );
  });

  it('recovers token via getUser() refresh fallback when getSession returns null', async () => {
    // First getSession (primary) -> null; getUser -> user; second getSession -> token.
    mockSupabaseAuth.getSession
      .mockResolvedValueOnce(sessionWith(null))
      .mockResolvedValueOnce(sessionWith('recovered-token'));
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: { id: 'u1' } },
      error: null,
    });
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');
    expect(lastFetchHeaders().Authorization).toBe('Bearer recovered-token');
    expect(mockLogger.info).toHaveBeenCalledWith(
      expect.stringContaining('recovered token via getUser')
    );
  });

  it('swallows a getSession() throw and logs a warning', async () => {
    mockSupabaseAuth.getSession.mockReset();
    mockSupabaseAuth.getSession
      .mockRejectedValueOnce(new Error('boom')) // primary throws -> caught + warn
      .mockResolvedValue(sessionWith(null)); // refresh path also yields nothing
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: null },
      error: null,
    });
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');
    expect(mockLogger.warn).toHaveBeenCalledWith(
      '[AUTH] getSession() failed',
      expect.any(Error)
    );
    // No auth header because no token was found.
    expect(lastFetchHeaders().Authorization).toBeUndefined();
  });

  it('falls back to SecureStore and re-hydrates the session', async () => {
    mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: null },
      error: null,
    });
    mockGetItemAsync.mockResolvedValue(
      JSON.stringify({
        access_token: 'stored-token',
        refresh_token: 'stored-refresh',
      })
    );
    mockSupabaseAuth.setSession.mockResolvedValue(
      sessionWith('restored-fresh-token')
    );
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');
    expect(mockSupabaseAuth.setSession).toHaveBeenCalledWith({
      access_token: 'stored-token',
      refresh_token: 'stored-refresh',
    });
    expect(lastFetchHeaders().Authorization).toBe(
      'Bearer restored-fresh-token'
    );
    expect(mockLogger.info).toHaveBeenCalledWith(
      expect.stringContaining('restored from SecureStore')
    );
  });

  it('does not send a persisted token when Supabase rejects session restore', async () => {
    mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: null },
      error: null,
    });
    mockGetItemAsync.mockResolvedValue(
      JSON.stringify({
        access_token: 'rejected-token',
        refresh_token: 'invalid-refresh',
      })
    );
    mockSupabaseAuth.setSession.mockResolvedValue({
      error: new Error('invalid refresh token'),
    });
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');

    expect(lastFetchHeaders().Authorization).toBeUndefined();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      '[AUTH] getAuthToken: SecureStore session restore failed',
      expect.any(Error)
    );
  });

  it('ignores SecureStore payload missing refresh_token', async () => {
    mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: null },
      error: null,
    });
    mockGetItemAsync.mockResolvedValue(
      JSON.stringify({ access_token: 'partial' })
    );
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');
    expect(mockSupabaseAuth.setSession).not.toHaveBeenCalled();
    expect(lastFetchHeaders().Authorization).toBeUndefined();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('no token available from any source')
    );
  });

  it('swallows a SecureStore throw and returns null token', async () => {
    mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: null },
      error: null,
    });
    mockGetItemAsync.mockRejectedValue(new Error('keystore locked'));
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');
    expect(lastFetchHeaders().Authorization).toBeUndefined();
  });

  it('does not recover when getUser succeeds but session still lacks a token', async () => {
    // getUser returns a user, but the follow-up getSession yields no access_token,
    // so the getUser-refresh branch falls through to SecureStore (also empty).
    mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: { id: 'u1' } },
      error: null,
    });
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');
    expect(lastFetchHeaders().Authorization).toBeUndefined();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('no token available from any source')
    );
  });

  it('swallows a getUser() throw (no session at all)', async () => {
    mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
    mockSupabaseAuth.getUser.mockRejectedValue(new Error('no session'));
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );

    await client.get('/me');
    expect(lastFetchHeaders().Authorization).toBeUndefined();
  });
});

// ===========================================================================
// HTTP verb methods — method + body wiring through the real ApiClient.
// ===========================================================================
describe('HTTP verbs', () => {
  let client: typeof import('../mobileApiClient').mobileApiClient;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    client = importFresh().mobileApiClient;
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: { done: true } })
    );
  });

  function lastCall() {
    return (global.fetch as jest.Mock).mock.calls.at(-1);
  }

  it('GET sends method GET with no body', async () => {
    await client.get('/items');
    const [url, opts] = lastCall();
    expect(url).toBe('https://api.test/items');
    expect(opts.method).toBe('GET');
    expect(opts.body).toBeUndefined();
  });

  it('POST serializes body to JSON', async () => {
    await client.post('/items', { name: 'x' });
    const [, opts] = lastCall();
    expect(opts.method).toBe('POST');
    expect(opts.body).toBe(JSON.stringify({ name: 'x' }));
  });

  it('POST with no data leaves body undefined', async () => {
    await client.post('/items');
    const [, opts] = lastCall();
    expect(opts.method).toBe('POST');
    expect(opts.body).toBeUndefined();
  });

  it('PUT serializes body to JSON', async () => {
    await client.put('/items/1', { name: 'y' });
    const [, opts] = lastCall();
    expect(opts.method).toBe('PUT');
    expect(opts.body).toBe(JSON.stringify({ name: 'y' }));
  });

  it('PUT with no data leaves body undefined', async () => {
    await client.put('/items/1');
    const [, opts] = lastCall();
    expect(opts.body).toBeUndefined();
  });

  it('PATCH serializes body to JSON', async () => {
    await client.patch('/items/1', { name: 'z' });
    const [, opts] = lastCall();
    expect(opts.method).toBe('PATCH');
    expect(opts.body).toBe(JSON.stringify({ name: 'z' }));
  });

  it('PATCH with no data leaves body undefined', async () => {
    await client.patch('/items/1');
    const [, opts] = lastCall();
    expect(opts.body).toBeUndefined();
  });

  it('DELETE sends method DELETE', async () => {
    await client.delete('/items/1');
    const [, opts] = lastCall();
    expect(opts.method).toBe('DELETE');
  });

  it('returns parsed text for non-JSON responses', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ contentType: 'text/plain', textBody: 'plain-text' })
    );
    const res = await client.get('/text');
    expect(res).toBe('plain-text');
  });

  it('rejects absolute URLs before disclosing a bearer token', async () => {
    await expect(client.get('https://other.host/abs')).rejects.toThrow(
      'relative path'
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// request() 401 -> refresh -> retry path.
// ===========================================================================
describe('401 refresh-and-retry', () => {
  let client: typeof import('../mobileApiClient').mobileApiClient;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    client = importFresh().mobileApiClient;
  });

  it.each([
    {
      status: 401,
      jsonBody: {
        message: 'Protected by Vercel Authentication',
        error: { code: '401', message: 'Protected deployment' },
      },
    },
    { status: 403, jsonBody: { error: { message: 'Protected deployment' } } },
    {
      status: 401,
      contentType: 'text/html',
      textBody: '<html>Authentication Required</html>',
    },
    { status: 200, contentType: 'text/html', textBody: '<html>Login</html>' },
    { status: 302 },
    { status: 307 },
  ])('keeps sign-in when a hosting gate returns %j', async (init) => {
    (global.fetch as jest.Mock).mockResolvedValue(makeResponse(init));
    await expect(client.get('/api/users/profile')).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
    expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
  });

  it.each([
    {
      status: 401,
      jsonBody: { message: 'Protected by Vercel Authentication' },
    },
    { status: 401, contentType: 'text/html' },
    { status: 200, contentType: 'text/html' },
    { status: 302 },
  ])(
    'does not refresh or sign out on an upload hosting gate %j',
    async (init) => {
      (global.fetch as jest.Mock).mockResolvedValue(makeResponse(init));
      await expect(
        client.postFormData('/api/upload', new FormData())
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
      expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
      expect((global.fetch as jest.Mock).mock.calls[0][1].redirect).toBe(
        'manual'
      );
    }
  );

  it('keeps sign-in if a refreshed request encounters the deployment gate', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(makeResponse({ status: 401 }))
      .mockResolvedValueOnce(
        makeResponse({
          status: 401,
          jsonBody: { message: 'Protected by Vercel Authentication' },
        })
      );
    await expect(client.get('/api/users/profile')).rejects.toMatchObject({
      code: 'DEPLOYMENT_PROTECTED',
    });
    expect(mockSupabaseAuth.refreshSession).toHaveBeenCalledTimes(1);
    expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
  });

  it('keeps sign-in across concurrent hosting rejections', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({
        status: 401,
        jsonBody: { message: 'Protected by Vercel Authentication' },
      })
    );
    const results = await Promise.allSettled([
      client.get('/api/users/profile'),
      client.get('/api/jobs'),
    ]);
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
    expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
  });

  it.each([
    { status: 503, code: 'unexpected_failure' },
    { status: 429, code: 'over_request_rate_limit' },
    { name: 'AuthRetryableFetchError', status: 0 },
  ])(
    'does not erase a session on transient refresh failure %j',
    async (error) => {
      (global.fetch as jest.Mock).mockResolvedValue(
        makeResponse({ status: 401 })
      );
      mockSupabaseAuth.refreshSession.mockResolvedValue({
        data: { session: null },
        error,
      });
      await expect(client.get('/api/jobs')).rejects.toBeDefined();
      expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
    }
  );

  it('does not sign out a different account after an old request fails', async () => {
    (global.fetch as jest.Mock).mockImplementation(async () => {
      mockSupabaseAuth.getSession.mockResolvedValue(
        sessionWith('different-account-token')
      );
      return makeResponse({ status: 401 });
    });
    await expect(client.get('/api/jobs')).rejects.toBeDefined();
    expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
  });

  it('leaves an expired session when even the refreshed token is rejected', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({
        status: 401,
        jsonBody: { code: 'SESSION_TIMEOUT', message: 'Sign in again' },
      })
    );
    await expect(client.get('/api/jobs')).rejects.toBeDefined();
    expect(mockSupabaseAuth.refreshSession).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('preserves the session when the retry fails with a permission error', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(makeResponse({ status: 401 }))
      .mockResolvedValueOnce(makeResponse({ status: 403 }));
    await expect(client.get('/api/jobs')).rejects.toBeDefined();
    expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
  });

  it('leaves an expired session after an upload is rejected again', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ status: 401 })
    );
    await expect(
      client.postFormData('/api/upload', new FormData())
    ).rejects.toThrow('Upload failed: 401');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('refreshes the session on 401 and retries with the new token', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(
        makeResponse({ status: 401, ok: false, jsonBody: { message: 'no' } })
      )
      .mockResolvedValueOnce(makeResponse({ jsonBody: { recovered: true } }));

    const res = await client.get('/secure');
    expect(res).toEqual({ recovered: true });
    expect(mockSupabaseAuth.refreshSession).toHaveBeenCalledTimes(1);

    const retryHeaders = (global.fetch as jest.Mock).mock.calls[1][1]
      .headers as Record<string, string>;
    expect(retryHeaders.Authorization).toBe('Bearer ' + REFRESHED_TOKEN);
  });

  it('signs out and rejects when refresh fails on 401', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ status: 401, ok: false, jsonBody: { message: 'no' } })
    );
    mockSupabaseAuth.refreshSession.mockResolvedValue({
      data: { session: null },
      error: { message: 'refresh expired', code: 'refresh_token_not_found' },
    });

    await expect(client.get('/secure')).rejects.toBeDefined();
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledTimes(1);
    expect(mockLogger.warn).toHaveBeenCalledWith('Session expired');
  });

  it('signs out with a synthesized error when refresh returns null session and null error', async () => {
    // error is null AND data.session is null -> performTokenRefresh uses
    // `new Error('Session expired')` as the rejection.
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ status: 401, ok: false, jsonBody: { message: 'no' } })
    );
    mockSupabaseAuth.refreshSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });

    await expect(client.get('/secure')).rejects.toThrow('Session expired');
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledTimes(1);
  });

  it('rejects when refreshSession itself throws', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ status: 401, ok: false, jsonBody: { message: 'no' } })
    );
    mockSupabaseAuth.refreshSession.mockRejectedValue(new Error('network'));

    await expect(client.get('/secure')).rejects.toThrow('network');
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Token refresh failed',
      expect.any(Error)
    );
  });

  it('queues concurrent 401s so refresh happens once', async () => {
    // Both initial requests get 401; a single refresh serves both; both retries succeed.
    let deferredResolve: (v: unknown) => void = () => {};
    const refreshGate = new Promise((r) => {
      deferredResolve = r;
    });
    mockSupabaseAuth.refreshSession.mockImplementation(async () => {
      await refreshGate;
      return {
        data: { session: { access_token: QUEUED_TOKEN } },
        error: null,
      };
    });

    (global.fetch as jest.Mock).mockImplementation(async (_url, opts) => {
      const auth = (opts.headers as Record<string, string>).Authorization;
      if (auth === 'Bearer ' + QUEUED_TOKEN) {
        return makeResponse({ jsonBody: { served: true } });
      }
      return makeResponse({
        status: 401,
        ok: false,
        jsonBody: { message: 'no' },
      });
    });

    const p1 = client.get('/a');
    const p2 = client.get('/b');
    // Let both initial 401s land and enqueue, then release refresh.
    await Promise.resolve();
    await Promise.resolve();
    deferredResolve(undefined);

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ served: true });
    expect(r2).toEqual({ served: true });
    // Only one refresh despite two concurrent 401s.
    expect(mockSupabaseAuth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('does not multiply query retries with hidden HTTP retries on server errors', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({
        status: 500,
        ok: false,
        jsonBody: { message: 'Unavailable' },
      })
    );
    await expect(client.get('/unavailable')).rejects.toBeDefined();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
  });

  it('rethrows non-401 errors without refreshing', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({
        status: 400,
        ok: false,
        jsonBody: { message: 'bad request' },
      })
    );
    await expect(client.get('/bad')).rejects.toBeDefined();
    expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// postFormData() — file upload path.
// ===========================================================================
describe('postFormData', () => {
  let client: typeof import('../mobileApiClient').mobileApiClient;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    client = importFresh().mobileApiClient;
  });

  it('uploads with auth header and parses JSON response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: { uploaded: true } })
    );
    const fd = new FormData();
    const res = await client.postFormData('/upload', fd);
    expect(res).toEqual({ uploaded: true });

    const [url, opts] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.test/upload');
    expect(opts.method).toBe('POST');
    expect(opts.body).toBe(fd);
    expect((opts.headers as Record<string, string>).Authorization).toBe(
      'Bearer ' + PRIMARY_TOKEN
    );
  });

  it('rejects absolute upload URLs before attaching a bearer token', async () => {
    await expect(
      client.postFormData('https://cdn.test/u', new FormData())
    ).rejects.toThrow('relative path');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('omits Authorization header when no token is available', async () => {
    mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
    mockSupabaseAuth.getUser.mockResolvedValue({
      data: { user: null },
      error: null,
    });
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ jsonBody: {} })
    );
    await client.postFormData('/upload', new FormData());
    expect(
      (global.fetch as jest.Mock).mock.calls[0][1].headers.Authorization
    ).toBeUndefined();
  });

  it('refreshes token on 401 and retries the upload', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(makeResponse({ status: 401, ok: false }))
      .mockResolvedValueOnce(makeResponse({ jsonBody: { uploaded: true } }));

    const res = await client.postFormData('/upload', new FormData());
    expect(res).toEqual({ uploaded: true });
    expect(mockSupabaseAuth.refreshSession).toHaveBeenCalledTimes(1);
    const retryHeaders = (global.fetch as jest.Mock).mock.calls[1][1]
      .headers as Record<string, string>;
    expect(retryHeaders.Authorization).toBe('Bearer ' + REFRESHED_TOKEN);
  });

  it('preserves actionable upload validation errors', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({
        status: 400,
        ok: false,
        jsonBody: {
          error: 'You must be at the job location to upload before photos.',
        },
      })
    );
    await expect(
      client.postFormData('/upload', new FormData())
    ).rejects.toMatchObject({
      message: 'You must be at the job location to upload before photos.',
      statusCode: 400,
    });
  });

  it('throws Upload failed on a non-ok (non-401) response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      makeResponse({ status: 500, ok: false })
    );
    await expect(
      client.postFormData('/upload', new FormData())
    ).rejects.toThrow('Upload failed: 500');
  });

  it('throws Upload failed when retry after 401 still fails', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(makeResponse({ status: 401, ok: false }))
      .mockResolvedValueOnce(makeResponse({ status: 403, ok: false }));
    await expect(
      client.postFormData('/upload', new FormData())
    ).rejects.toThrow('Upload failed: 403');
  });
});

// ===========================================================================
// Singleton export sanity.
// ===========================================================================
describe('session lookup deadline', () => {
  afterEach(() => jest.useRealTimers());

  it('rejects a stalled lookup and never sends the abandoned save after late auth', async () => {
    jest.useFakeTimers();
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    let resolveSession!: (value: ReturnType<typeof sessionWith>) => void;
    mockSupabaseAuth.getSession.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSession = resolve;
        })
    );
    const client = importFresh().mobileApiClient;
    const result = client.post('/save', { title: 'Synthetic' });
    const rejected = expect(result).rejects.toThrow('Session check timed out');
    await jest.advanceTimersByTimeAsync(30000);
    await rejected;
    resolveSession(sessionWith('late-token'));
    await jest.advanceTimersByTimeAsync(1);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockSupabaseAuth.getUser).not.toHaveBeenCalled();
  });

  it('bounds session restoration before an upload starts', async () => {
    jest.useFakeTimers();
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    mockSupabaseAuth.getSession.mockImplementationOnce(
      () => new Promise(() => {})
    );
    const result = importFresh().mobileApiClient.postFormData(
      '/upload',
      new FormData()
    );
    const rejected = expect(result).rejects.toThrow('Session check timed out');
    await jest.advanceTimersByTimeAsync(30000);
    await rejected;
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('mobileApiClient singleton', () => {
  it('exposes the public verb surface', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    const { mobileApiClient } = importFresh();
    expect(typeof mobileApiClient.get).toBe('function');
    expect(typeof mobileApiClient.post).toBe('function');
    expect(typeof mobileApiClient.put).toBe('function');
    expect(typeof mobileApiClient.patch).toBe('function');
    expect(typeof mobileApiClient.delete).toBe('function');
    expect(typeof mobileApiClient.postFormData).toBe('function');
  });
});

describe('account-bound retries', () => {
  let client: ReturnType<typeof importFresh>['mobileApiClient'];
  beforeEach(() => {
    client = importFresh().mobileApiClient;
  });

  describe.each(['json', 'upload'] as const)('%s', (kind) => {
    const send = () =>
      kind === 'json'
        ? client.patch('/api/user/notification-preferences', {
            push_enabled: false,
          })
        : client.postFormData('/api/contractor/upload-photos', new FormData());
    const unauthorized = () =>
      makeResponse({
        status: 401,
        ok: false,
        jsonBody: { message: 'expired' },
      });

    it('does not refresh or replay an old request after another account signs in', async () => {
      (global.fetch as jest.Mock).mockImplementationOnce(async () => {
        mockSupabaseAuth.getSession.mockResolvedValue(
          sessionWith(accountToken('new', 'account-b', 'session-b'))
        );
        return unauthorized();
      });
      await expect(send()).rejects.toThrow('Your sign-in changed');
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
      expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
    });

    it('rejects a different account returned while refresh is pending', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce(unauthorized());
      mockSupabaseAuth.refreshSession.mockImplementationOnce(async () => {
        const next = accountToken('new', 'account-b', 'session-b');
        mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(next));
        return sessionWith(next);
      });
      await expect(send()).rejects.toThrow('Your sign-in changed');
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
    });

    it('does not replay a refreshed request after sign-out', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce(unauthorized());
      mockSupabaseAuth.refreshSession.mockImplementationOnce(async () => {
        mockSupabaseAuth.getSession.mockResolvedValue(sessionWith(null));
        return sessionWith(REFRESHED_TOKEN);
      });
      await expect(send()).rejects.toThrow('Your sign-in changed');
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
    });

    it('does not replay after the same account starts a different sign-in session', async () => {
      (global.fetch as jest.Mock).mockImplementationOnce(async () => {
        mockSupabaseAuth.getSession.mockResolvedValue(
          sessionWith(accountToken('new', 'account-a', 'session-b'))
        );
        return unauthorized();
      });
      await expect(send()).rejects.toThrow('Your sign-in changed');
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
      expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
    });

    it('fails closed when the original account cannot be determined', async () => {
      mockSupabaseAuth.getSession.mockResolvedValue(
        sessionWith('invalid-token')
      );
      (global.fetch as jest.Mock).mockResolvedValueOnce(unauthorized());
      await expect(send()).rejects.toThrow('Your sign-in changed');
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockSupabaseAuth.refreshSession).not.toHaveBeenCalled();
      expect(mockSupabaseAuth.signOut).not.toHaveBeenCalled();
    });
  });
});

describe('account-bound mobile writes', () => {
  function accountClient() {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
    let api!: typeof import('../mobileApiClient').mobileApiClient;
    let session!: typeof import('../../services/offline/outboxSession');
    jest.isolateModules(() => {
      api = jest.requireActual<typeof import('../mobileApiClient')>(
        '../mobileApiClient'
      ).mobileApiClient;
      session = jest.requireActual<
        typeof import('../../services/offline/outboxSession')
      >('../../services/offline/outboxSession');
    });
    session.setOutboxAccount('account-a');
    return { api, session };
  }

  it('does not use another account token for a protected write', async () => {
    const { api } = accountClient();
    mockSupabaseAuth.getSession.mockResolvedValue(
      sessionWith(accountToken('other', 'account-b'))
    );
    await expect(
      api.post('/send', {}, { expectedUserId: 'account-a' })
    ).rejects.toThrow(/sign-in changed/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('cancels a pending upload when the original session is revoked', async () => {
    const { api, session } = accountClient();
    const upload = api.postFormData('/upload', new FormData());
    session.setOutboxAccount(null);
    await expect(upload).rejects.toThrow();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
