// The local Next server and integration runner both use this test-only alias.
// Keep the real SDK, auth, idempotency options and responses. Mark resources at
// creation so hosted test webhooks can identify the separate loopback ledger.
import { stripe as client } from '../../lib/stripe';
import type Stripe from 'stripe';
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

// Checkout metadata is not copied onto the subscription by Stripe. Label both
// for the isolated runner, leaving all pricing and trial settings untouched.
function markTrialCheckout(checkout: Stripe['checkout']) {
  return new Proxy(checkout, {
    get(target, property) {
      if (property !== 'sessions') return Reflect.get(target, property);
      return new Proxy(target.sessions, {
        get(sessions, action) {
          if (action !== 'create') return Reflect.get(sessions, action);
          return (
            params: Stripe.Checkout.SessionCreateParams,
            options?: Stripe.RequestOptions
          ) => {
            const marker = { mintenance_target: 'isolated_ci_v1' };
            const subscription = params.subscription_data;
            return sessions.create({
              ...params,
              metadata: { ...params.metadata, ...marker },
              ...(subscription && {
                subscription_data: {
                  ...subscription,
                  metadata: { ...subscription.metadata, ...marker },
                },
              }),
            }, options);
          };
        },
      });
    },
  });
}

export const stripe = new Proxy(client, {
  get(target, key) {
    if (key === 'checkout' && process.env.TRIAL_CHECKOUT_BROWSER_TESTS === '1')
      return markTrialCheckout(target.checkout);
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
