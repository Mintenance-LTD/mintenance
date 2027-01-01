// Linux only. Run in the disposable payment job with the pinned QA test
// account. A local signing secret is generated afresh for each run.
// PAYMENT_BROWSER_TESTS=1 TRIAL_CHECKOUT_BROWSER_TESTS=1 \
//   node scripts/readiness/run-payment-sandbox.cjs <sandbox-env> <local-status-json>
import { it } from 'vitest';

it.skipIf(process.env.TRIAL_CHECKOUT_BROWSER_TESTS !== '1')(
  'keeps founders free and confirms a Landlord trial via hosted Stripe Checkout and its signed webhook',
  async () => {
    const { verifyHostedTrial } =
      await import('../../test/integration/trial-checkout-browser');
    await verifyHostedTrial();
  },
  600_000
);
