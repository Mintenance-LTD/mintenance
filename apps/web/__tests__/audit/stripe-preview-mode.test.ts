// @vitest-environment node
const constructed = vi.hoisted(() => vi.fn());
vi.mock('stripe', () => ({
  default: class {
    balance = {};
    constructor() {
      constructed();
    }
  },
}));
vi.mock('@mintenance/shared', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('NEXT_PHASE', undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each([
  ['sk_live_fixture', 'pk_live_fixture'],
  ['sk_test_fixture', 'pk_live_fixture'],
  ['sk_live_fixture', 'pk_test_fixture'],
  ['sk_test_fixture', undefined],
])('blocks unsafe preview keys before SDK initialization (%#)', async (secret, publishable) => {
  vi.stubEnv('STRIPE_SECRET_KEY', secret);
  vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', publishable);
  const { stripe } = await import('@/lib/stripe');
  expect(() => stripe.balance).toThrow('Stripe previews require a pair of test keys');
  expect(constructed).not.toHaveBeenCalled();
});

it.each([
  ['preview', 'test'],
  ['production', 'live'],
])('initializes the SDK for %s with the correct key mode', async (target, mode) => {
  vi.stubEnv('VERCEL_ENV', target);
  vi.stubEnv('STRIPE_SECRET_KEY', `sk_${mode}_fixture`);
  vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', `pk_${mode}_fixture`);
  const { stripe } = await import('@/lib/stripe');
  expect(stripe.balance).toBeDefined();
  expect(constructed).toHaveBeenCalledTimes(1);
});

it('keeps a missing webhook secret unavailable during preview validation fallback', async () => {
  vi.stubEnv('JWT_SECRET', 'invalid');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', undefined);
  vi.stubEnv('STRIPE_SECRET_KEY', undefined);
  vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', undefined);
  const warning = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const { env } = await import('@/lib/env');
  expect(warning).toHaveBeenCalled();
  expect(env.STRIPE_WEBHOOK_SECRET).toBeUndefined();
  expect(env.STRIPE_SECRET_KEY).toBe('');
  expect(env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY).toBe('');
});
