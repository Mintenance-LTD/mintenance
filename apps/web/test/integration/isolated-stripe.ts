// The local Next server and integration runner both use this test-only alias.
// Keep the real SDK, auth, idempotency options and responses. Mark resources at
// creation so hosted test webhooks can identify the separate loopback ledger.
import { stripe as client } from '../../lib/stripe';
export * from '../../lib/stripe';

if (
  process.env.PAYMENT_SANDBOX_TESTS !== '1' ||
  process.env.INTEGRATION_TESTS !== '1' ||
  process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:57321' ||
  process.env.SUPABASE_TEST_URL !== 'http://127.0.0.1:57321' ||
  !process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') ||
  !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_')
) {
  throw new Error('Isolated Stripe client requires test keys and the local payment database');
}

const resources = new Set([
  'accounts',
  'charges',
  'customers',
  'paymentIntents',
  'paymentMethods',
  'refunds',
  'transfers',
]);

export const stripe = new Proxy(client, {
  get(target, key) {
    const resource = Reflect.get(target, key);
    if (typeof key !== 'string' || !resources.has(key)) return resource;
    return new Proxy(resource, {
      get(api, action) {
        const method = Reflect.get(api, action);
        const reversal = key === 'transfers' && action === 'createReversal';
        if (action !== 'create' && !reversal) return method;
        return (...args: unknown[]) => {
          const index = reversal ? 1 : 0;
          const params = args[index] as { metadata?: Record<string, string> };
          args[index] = {
            ...params,
            metadata: {
              ...params?.metadata,
              mintenance_target: 'isolated_ci_v1',
            },
          };
          return Reflect.apply(method, api, args);
        };
      },
    });
  },
});
