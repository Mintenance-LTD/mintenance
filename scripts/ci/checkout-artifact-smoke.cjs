// Only the two disposable installed-app jobs may sign in with this fixture.
// Maestro can echo input and device content. Do not stream or upload its output.
const { spawnSync } = require('node:child_process');
const env = process.env;
const ios = process.platform === 'darwin';
if (
  env.GITHUB_ACTIONS !== 'true' ||
  env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  env.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
  env.GITHUB_REF !== 'refs/heads/qa/trial-20270101' ||
  env.GITHUB_EVENT_NAME !== 'push' ||
  env.APP_ID !== (ios ? 'com.mintenance.app' : 'com.mintenance.app.staging') ||
  (ios ? !env.QA_DEVICE : process.platform !== 'linux')
)
  throw Error('Expected the disposable staging device job');
if (!env.MAESTRO_FIXTURE_EMAIL || !env.MAESTRO_FIXTURE_PASSWORD)
  throw Error('Missing staging homeowner fixture');

const run = spawnSync(
  'maestro',
  [
    ...(ios ? ['--device', env.QA_DEVICE] : []),
    'test',
    '-e',
    'APP_ID=' + env.APP_ID,
    'scripts/ci/checkout-artifact-smoke.yaml',
  ],
  {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    timeout: 15 * 60 * 1000,
  }
);
if (run.status !== 0) {
  const lines = ((run.stdout || '') + (run.stderr || '')).split('\n');
  const checks = [
    'Launch app',
    'email-input',
    'password-input',
    'home-screen',
    'profile-scroll',
    'Subscription',
    'Available Plans',
    'Your early-access grant',
  ].filter((name) =>
    lines.some((line) => line.includes(name) && line.includes('COMPLETED'))
  );
  console.error('Subscription verification failed. Completed checks', checks);
  const safe = Object.fromEntries(
    Object.entries(env).filter(([k]) => !k.startsWith('MAESTRO_FIXTURE_'))
  );
  const probe = spawnSync(
    'maestro',
    [...(ios ? ['--device', env.QA_DEVICE] : []), 'hierarchy'],
    {
      env: safe,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 60000,
    }
  );
  if (probe.status === 0)
    console.error(
      'Current checks',
      [
        'login-error-banner',
        'Please fill in all fields',
        'Login failed',
        'Invalid email or password',
        'Incorrect email or password',
        'Too many attempts',
        'Unable to sign in',
        'connection',
        'Network error',
        'timed out',
        'Please confirm your email',
        'login-submit',
        'Verification code',
        'Skip for now',
        'Save Password',
        'Not Now',
        'home-screen',
        'Profile tab',
        'profile-scroll',
        'Subscription',
        'Available Plans',
        'Review offer',
        'Your early-user benefits are active',
        'Your early-access grant',
        'If this is your first paid plan',
        '£49.99',
        'Failed to load subscription',
        'Screen Error',
        'beta access',
      ].filter((s) => probe.stdout.includes(s))
    );
  process.exitCode = 1;
} else {
  console.log(
    'Verified Agency trial terms or founder benefits without checkout.'
  );
}
