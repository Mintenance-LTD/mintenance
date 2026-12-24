const production = 'https://ukrjudtlvapiajkjbcrd.supabase.co';
async function checkHostedAuth({ key, url, request = fetch } = {}) {
  if (!key) throw new Error('Missing password protection read credential');
  if (url !== production && url !== production + '/')
    throw new Error('Password protection database target mismatch');
  async function read(name) {
    const response = await request(production + '/rest/v1/rpc/' + name, {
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
    });
    if (response.status !== 200 || response.redirected) {
      throw new Error(
        'Production password write guard is missing, disabled or unverified'
      );
    }
    return response.json().catch(() => null);
  }
  // An absent, disabled or broken guard must never select compatibility.
  const strict = await read('password_guard_ready');
  const mode = await read('password_write_mode');
  if (
    (mode === 'strict' && strict === true) ||
    (mode === 'compatibility' && strict === false)
  )
    return mode;
  throw new Error('Production password protection mode unverified');
}

// Probe a public known-breached test vector, never an account password.
// This request is completely independent of the authenticated database calls.
async function checkBreachService(request = fetch) {
  const res = await request('https://api.pwnedpasswords.com/range/5BAA6', {
    headers: {
      'User-Agent': 'Mintenance-Security-Check',
      'Add-Padding': 'true',
    },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (
    res.status !== 200 ||
    res.redirected ||
    !/^1E4C9B93F3F0682250B6CF8331B7EE68FD8:[1-9]\d*\r?$/im.test(
      await res.text()
    )
  )
    throw new Error('Password range check unavailable');
}

module.exports = { checkHostedAuth, checkBreachService };
if (require.main === module) {
  checkHostedAuth({
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  })
    .then(async (mode) => {
      require('./public-release-evidence.cjs').checkStage(mode, process.env);
      await checkBreachService();
      console.log('Verified password protection mode: ' + mode);
    })
    .catch(() => {
      console.error(
        'Production blocked. Could not verify password write protection.'
      );
      process.exitCode = 1;
    });
}
