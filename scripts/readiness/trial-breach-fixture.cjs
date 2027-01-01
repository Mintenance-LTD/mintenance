// Copied into the isolated CI server only. No fallback to a network provider
// or blanket "clean" answer. Every other input must fail closed.
const { createHash } = require('node:crypto');

async function checkPasswordBreach(password) {
  const env = process.env;
  const isolated =
    env.NODE_ENV === 'development' &&
    !env.VERCEL_ENV &&
    env.E2E_TESTING === 'true' &&
    env.INTEGRATION_TESTS === '1' &&
    env.PAYMENT_SANDBOX_TESTS === '1' &&
    env.PAYMENT_BROWSER_TESTS === '1' &&
    env.TRIAL_CHECKOUT_BROWSER_TESTS === '1' &&
    env.NEXT_PUBLIC_APP_URL === 'http://127.0.0.1:3000' &&
    env.NEXT_PUBLIC_SUPABASE_URL === 'http://127.0.0.1:57321' &&
    env.SUPABASE_TEST_URL === env.NEXT_PUBLIC_SUPABASE_URL &&
    env.STRIPE_SECRET_KEY?.startsWith('sk_test_') &&
    env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_');
  if (
    !isolated ||
    !/^Uk7![a-f0-9]{2}(-[a-f0-9]{2}){21}$/.test(password) ||
    createHash('sha256').update(password).digest('hex') !==
      env.TRIAL_SIGNUP_PASSWORD_DIGEST
  ) {
    return { checked: false, isBreached: false };
  }
  return { checked: true, isBreached: false };
}

module.exports = { checkPasswordBreach };
