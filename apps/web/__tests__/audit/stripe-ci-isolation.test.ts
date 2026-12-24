// @vitest-environment node
const provider = vi.hoisted(() => ({
  create: vi.fn(),
  retrieve: vi.fn(),
  createReversal: vi.fn(),
}));
vi.mock('@/lib/stripe', () => ({
  stripe: {
    paymentIntents: provider,
    refunds: provider,
    charges: provider,
    customers: provider,
    transfers: provider,
    accounts: provider,
    paymentMethods: provider,
  },
}));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('PAYMENT_SANDBOX_TESTS', '1');
  vi.stubEnv('INTEGRATION_TESTS', '1');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:57321');
  vi.stubEnv('SUPABASE_TEST_URL', 'http://127.0.0.1:57321');
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
  vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_test_fixture');
});
afterEach(() => vi.unstubAllEnvs());

it.each([
  'paymentIntents', 'refunds', 'charges', 'transfers', 'accounts', 'customers', 'paymentMethods',
] as const)('marks %s before creation and preserves immutable input and options', async (name) => {
  const { stripe } = await import('../../test/integration/isolated-stripe');
  const metadata = Object.freeze({ jobId: 'test-job', mintenance_target: 'other' });
  const params = Object.freeze({ metadata, amount: 500 });
  const options = Object.freeze({ idempotencyKey: 'test-retry' });
  const result = { id: 'fixture' };
  provider.create.mockReturnValue(result);
  const create = stripe[name].create as (...args: unknown[]) => unknown;
  expect(create(params, options)).toBe(result);
  expect(provider.create).toHaveBeenCalledWith({
    amount: 500,
    metadata: { jobId: 'test-job', mintenance_target: 'isolated_ci_v1' },
  }, options);
  expect(metadata.mintenance_target).toBe('other');
});

it('leaves lookup arguments alone and marks reversals separately', async () => {
  const { stripe } = await import('../../test/integration/isolated-stripe');
  await stripe.paymentIntents.retrieve('pi_fixture');
  expect(provider.retrieve).toHaveBeenCalledWith('pi_fixture');
  await stripe.transfers.createReversal('tr_fixture', {});
  expect(provider.createReversal).toHaveBeenCalledWith('tr_fixture', {
    metadata: { mintenance_target: 'isolated_ci_v1' },
  });
});

it.each([
  ['PAYMENT_SANDBOX_TESTS', undefined],
  ['INTEGRATION_TESTS', undefined],
  ['NEXT_PUBLIC_SUPABASE_URL', 'https://example.test'],
  ['SUPABASE_TEST_URL', 'https://example.test'],
  ['STRIPE_SECRET_KEY', 'sk_live_fixture'],
  ['NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_live_fixture'],
])('rejects unsafe sandbox configuration for %s', async (key, value) => {
  vi.stubEnv(key, value);
  await expect(import('../../test/integration/isolated-stripe')).rejects.toThrow(
    'Isolated Stripe client requires test keys'
  );
  expect(provider.create).not.toHaveBeenCalled();
});
