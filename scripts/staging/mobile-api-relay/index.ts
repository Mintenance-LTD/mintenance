import { createMobileRelay } from './handler.ts';

const stagingSupabase = 'https://pzothyoipifjwnypzcuv.supabase.co';
const projectMatches = Deno.env.get('SUPABASE_URL') === stagingSupabase;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const allowedUserIds = [
  Deno.env.get('STAGING_MOBILE_RELAY_USER_IDS') ?? '',
  Deno.env.get('STAGING_MOBILE_E2E_USER_IDS') ?? '',
  Deno.env.get('STAGING_MOBILE_PHOTO_USER_IDS') ?? '',
]
  .flatMap((ids) => ids.split(','))
  .map((id) => id.trim().toLowerCase())
  .filter(Boolean);

Deno.serve(
  createMobileRelay({
    bypassSecret:
      projectMatches && anonKey
        ? (Deno.env.get('STAGING_MOBILE_RELAY_VERCEL_BYPASS') ?? '')
        : '',
    allowedUserIds,
    async verifyUser(token, signal) {
      const headers = { apikey: anonKey, authorization: `Bearer ${token}` };
      const response = await fetch(`${stagingSupabase}/auth/v1/user`, {
        headers,
        signal,
        redirect: 'error',
      });
      if ([401, 403].includes(response.status)) return null;
      if (!response.ok) throw new Error('Staging Auth unavailable');
      const user = await response.json();
      if (typeof user.id !== 'string') return null;
      const confirmed = typeof user.email_confirmed_at === 'string';
      if (!confirmed || !allowedUserIds.includes(user.id.toLowerCase())) {
        return { id: user.id, confirmed, betaApproved: false };
      }
      const access = await fetch(
        `${stagingSupabase}/rest/v1/rpc/mobile_beta_access`,
        {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: '{}',
          signal,
          redirect: 'error',
        }
      );
      if (!access.ok)
        throw new Error('Staging beta access verification unavailable');
      const grant = await access.json();
      // This isolated QA relay also accepts its explicitly configured test identity
      // when no grant exists. An explicit revocation always wins.
      return {
        id: user.id,
        confirmed,
        betaApproved: grant === true || grant === null,
      };
    },
    fetch,
  })
);
