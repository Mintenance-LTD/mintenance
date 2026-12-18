// This build always submits a one-use value to Auth. Even a project with
// native HIBP enabled needs the matching database guard before it may ship.
const production = 'https://ukrjudtlvapiajkjbcrd.supabase.co';
async function checkHostedAuth({ key, url, request = fetch } = {}) {
  if (!key) throw new Error('Missing password protection read credential');
  if (url !== production && url !== production + '/')
    throw new Error('Password protection database target mismatch');
  const response = await request(
    production + '/rest/v1/rpc/password_guard_ready',
    {
      method: 'POST',
      headers: {
        apikey: key,
        ...(key.startsWith('sb_secret_')
          ? {}
          : { Authorization: 'Bearer ' + key }),
        'Content-Type': 'application/json',
      },
      body: '{}',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    }
  );
  if (
    response.status !== 200 ||
    response.redirected ||
    (await response.json().catch(() => null)) !== true
  ) {
    throw new Error(
      'Production password write guard is missing, disabled or unverified'
    );
  }
}

module.exports = { checkHostedAuth };
if (require.main === module) {
  checkHostedAuth({
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  })
    .then(() => console.log('Production password write guard verified'))
    .catch(() => {
      console.error(
        'Production blocked. Could not verify password write protection.'
      );
      process.exitCode = 1;
    });
}
