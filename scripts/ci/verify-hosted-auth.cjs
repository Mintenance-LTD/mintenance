async function checkHostedAuth({ token, request = fetch } = {}) {
  if (!token)
    throw new Error('Missing Supabase Auth configuration read credential');
  const url =
    'https://api.supabase.com/v1/projects/ukrjudtlvapiajkjbcrd/config/auth';
  const response = await request(url, {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      'Supabase Auth configuration could not be checked (HTTP ' +
        response.status +
        ')'
    );
  const config = await response.json().catch(() => {
    throw new Error('Supabase Auth returned an invalid configuration response');
  });
  if (config?.password_hibp_enabled !== true) {
    throw new Error(
      'Enable leaked-password protection in production Supabase Auth before release'
    );
  }
}

module.exports = { checkHostedAuth };
if (require.main === module) {
  checkHostedAuth({
    token:
      process.env.SUPABASE_AUTH_CONFIG_TOKEN ||
      process.env.SUPABASE_ACCESS_TOKEN,
  })
    .then(() =>
      console.log(
        'Production Supabase Auth leaked-password protection verified'
      )
    )
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
