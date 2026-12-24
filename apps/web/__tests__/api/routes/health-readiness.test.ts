import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  env: {
    NODE_ENV: 'production',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only',
    UPSTASH_REDIS_REST_URL: 'https://redis.example.test/',
    UPSTASH_REDIS_REST_TOKEN: 'test-only',
    STRIPE_SECRET_KEY: 'sk_test_mock',
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_mock',
    STRIPE_WEBHOOK_SECRET: 'whsec_mock',
  },
  fetch: vi.fn(),
}));
vi.mock('@/lib/env', () => ({ env: mocks.env }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: () => ({ select: () => ({ limit: async () => ({ error: null }) }) }) },
}));
import { GET } from '@/app/api/health/route';

beforeEach(() => {
  vi.useFakeTimers();
  mocks.env.NODE_ENV = 'production';
  mocks.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  mocks.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_mock';
  mocks.env.STRIPE_WEBHOOK_SECRET = 'whsec_mock';
  mocks.env.UPSTASH_REDIS_REST_TOKEN = 'test-only';
  mocks.fetch.mockReset();
  vi.stubGlobal('fetch', mocks.fetch);
  mocks.fetch.mockImplementation(async (url: string) => new Response(
    JSON.stringify(url.includes('redis.example.test') ? { result: 'PONG' } : {}),
    { status: 200 },
  ));
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function probe() {
  return GET({} as never, {} as never);
}

it.each([
  ['sk_live_fixture', 'pk_test_fixture'],
  ['sk_test_fixture', 'pk_live_fixture'],
  ['sk_test_fixture', ''],
])('rejects unsafe preview payment configuration before contacting Stripe (%#)', async (secret, publishable) => {
  vi.stubEnv('VERCEL_ENV', 'preview');
  mocks.env.STRIPE_SECRET_KEY = secret;
  mocks.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = publishable;
  const response = await probe();
  expect(response.status).toBe(503);
  expect(mocks.fetch).not.toHaveBeenCalledWith(
    'https://api.stripe.com/v1/balance',
    expect.anything()
  );
});

it('uses a direct uncached bounded Redis probe and exposes no service details', async () => {
  const response = await probe();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.status).toBe('healthy');
  expect(body).not.toHaveProperty('services');
  expect(mocks.fetch).toHaveBeenCalledWith('https://redis.example.test/ping', expect.objectContaining({
    cache: 'no-store', signal: expect.any(AbortSignal),
  }));
});

it.each(['http', 'invalid', 'network'])('returns 503 for Redis %s failure', async (failure) => {
  mocks.fetch.mockImplementation(async (url: string) => {
    if (!url.includes('redis.example.test')) return new Response('{}');
    if (failure === 'network') throw new Error('connection failed');
    return new Response(JSON.stringify({ result: 'unexpected' }), { status: failure === 'http' ? 503 : 200 });
  });
  const response = await probe();
  expect(response.status).toBe(503);
  expect((await response.json()).status).toBe('unhealthy');
});

it.each([['production', 503, 'unhealthy'], ['development', 200, 'degraded']])(
  'handles missing Redis configuration in %s', async (environment, status, health) => {
    mocks.env.NODE_ENV = environment as string;
    mocks.env.UPSTASH_REDIS_REST_TOKEN = '';
    const response = await probe();
    expect(response.status).toBe(status);
    expect((await response.json()).status).toBe(health);
  },
);

it.each([
  ['preview', 200, 200, 'degraded'],
  ['preview', 401, 503, 'unhealthy'],
  ['preview', 503, 503, 'unhealthy'],
  ['production', 200, 503, 'unhealthy'],
] as const)('checks payments without webhook delivery on %s, Stripe %i', async (target, stripe, code, health) => {
  vi.stubEnv('VERCEL_ENV', target);
  mocks.env.STRIPE_WEBHOOK_SECRET = '';
  mocks.fetch.mockImplementation(async (url: string) =>
    url.includes('redis.example.test') ? Response.json({ result: 'PONG' }) : new Response('{}', {status: stripe}));
  const result = await probe();
  expect(result.status).toBe(code);
  const body = await result.json();
  expect(body.status).toBe(health);
  expect(body.paymentTesting).toBe(target === 'preview' ? 'isolated-qa' : undefined);
  if (target === 'preview') expect(mocks.fetch).toHaveBeenCalledWith('https://api.stripe.com/v1/balance', expect.objectContaining({ cache: 'no-store' }));
});
