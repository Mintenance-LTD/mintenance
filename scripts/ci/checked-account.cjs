// This runs only on the disposable hosted simulator after checking the signed package.
// Maestro can include entered values in its output. Never stream logs or upload traces.
const { spawnSync } = require('node:child_process');
const env = process.env;
if (
  env.GITHUB_ACTIONS !== 'true' ||
  env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  env.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
  env.GITHUB_REF !== 'refs/heads/qa/checked-auth-simulators' ||
  !['com.mintenance.app.staging', 'com.mintenance.app'].includes(env.APP_ID)
)
  throw Error('Disposable QA devices only');
const child = Object.fromEntries(
  Object.entries(env).filter(([key]) => !key.startsWith('MOBILE_E2E_'))
);
for (const [role, action] of [
  ['HOMEOWNER', 'Post a job'],
  ['CONTRACTOR', 'Find jobs'],
  ['PHOTO_HOMEOWNER', 'Post a job'],
  ['PHOTO_CONTRACTOR', 'Find jobs'],
]) {
  const email = env['MOBILE_E2E_' + role + '_EMAIL'],
    password = env['MOBILE_E2E_' + role + '_PASSWORD'];
  if (!email || !password) throw Error('Missing staging fixtures');
  const r = spawnSync(
    'maestro',
    [
      'test',
      '-e',
      'APP_ID=' + env.APP_ID,
      '-e',
      'ROLE_ACTION=' + action,
      '-e',
      'FIXTURE_ROLE=' + role,
      'scripts/ci/checked-account.yaml',
    ],
    {
      env: {
        ...child,
        MAESTRO_FIXTURE_EMAIL: email,
        MAESTRO_FIXTURE_PASSWORD: password,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 12 * 60 * 1000,
    }
  );
  if (r.status !== 0) {
    process.exitCode = 1;
    const output = (r.stdout || '') + (r.stderr || '');
    // Use a fixed allowlist. A screenshot or raw hierarchy can expose
    // the account, private job details or authentication state.
    const probe = spawnSync('maestro', ['hierarchy'], {
      env: child,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 90000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const markers = [
      'login-screen',
      'login-submit',
      'login-error-banner',
      'home-screen',
      'home-scroll-view',
      'Home tab',
      'Jobs tab',
      'Find jobs',
      'Post a job',
      'Not Now',
      'Skip for now',
      'Save Password',
      'Screen Error',
      'Oops! Something went wrong',
      'Take a quick tour',
      'Verification code',
      'Sign in to an existing account',
    ];
    console.info(
      role,
      'screen after failure',
      probe.status === 0
        ? markers.filter((marker) => probe.stdout.includes(marker))
        : 'unavailable'
    );
    const checkpoints = [
      'Launch app',
      'email-input',
      'password-input',
      'login-submit',
      'Enter',
      'Skip onboarding',
      action,
      'home-screen',
      'login-error-banner',
      'Jobs tab',
      'Photo workflow',
      'Upload Before Photos',
      'Take a photo',
      'Choose from gallery',
    ];
    const passed = checkpoints.filter((key) =>
      output
        .split('\n')
        .some((line) => line.includes(key) && line.includes('COMPLETED'))
    );
    // Only print fixed labels. The raw matcher and typed values are private.
    const failed =
      [
        ['input', /Input text.*FAILED/i],
        ['keyboard', /(?:keyboard|press key).*FAILED/i],
        ['scroll', /scrolling.*FAILED/i],
        ['element', /(?:assert|tap on).*FAILED/i],
        ['startup', /driver.*(?:timeout|start)/i],
      ].find(([, pattern]) => pattern.test(output))?.[0] ?? 'other';
    console.error(
      role,
      failed,
      'last completed checks:',
      passed.join(', ') || 'none',
      r.error?.code === 'ETIMEDOUT' ? 'timeout' : ''
    );
  } else
    console.log(
      role,
      'dashboard and primary action visible',
      role.startsWith('PHOTO_') ? 'and photo fixture checked' : ''
    );
}
