import Stripe from 'npm:stripe@22.3.2';
import { createStagingRelay } from './handler.ts';

const stripe = new Stripe('sk_test_verification_only');
const cryptoProvider = Stripe.createSubtleCryptoProvider();

// The only outbound origin is the protected native QA preview. Both relays
// use that same project's server-only automation credential.
Deno.serve(createStagingRelay(Deno.env.get('SUPABASE_URL') ?? '', {
  signingSecret: Deno.env.get('STAGING_STRIPE_WEBHOOK_SECRET') ?? '',
  bypassSecret: Deno.env.get('STAGING_MOBILE_RELAY_VERCEL_BYPASS') ?? '',
  verify: (body, signature, secret) => stripe.webhooks.constructEventAsync(
    body, signature, secret, 300, cryptoProvider,
  ),
  fetch,
}));
