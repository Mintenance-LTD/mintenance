// Only run the public, non-submitting wizard on the freshly installed
// simulator/emulator. The preceding job steps verify the archive and source.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const env = process.env;
const ios = process.platform === 'darwin';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
if (
  env.GITHUB_ACTIONS !== 'true' ||
  env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  env.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
  env.GITHUB_REF !== 'refs/heads/qa/trial-20270101' ||
  env.GITHUB_EVENT_NAME !== 'push' ||
  env.GITHUB_WORKFLOW_REF !==
    'Mintenance-LTD/mintenance/.github/workflows/agency-signup-qa.yml@refs/heads/qa/trial-20270101' ||
  env.RUNNER_DEBUG === '1' ||
  env.APP_ID !== (ios ? 'com.mintenance.app' : 'com.mintenance.app.staging') ||
  (ios ? !uuid.test(env.QA_DEVICE) : process.platform !== 'linux') ||
  !uuid.test(env.BUILD_ID) ||
  !/^[a-f0-9]{64}$/.test(env.BUILD_SHA256) ||
  Object.keys(env).some(
    (key) => key.startsWith('MAESTRO_FIXTURE_') || key === 'EXPO_TOKEN'
  )
) {
  throw Error('Expected only the disposable public signup job');
}

const device = ios ? ['--device', env.QA_DEVICE] : [];
function run(args, timeout) {
  return spawnSync('maestro', [...device, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    timeout,
  });
}
const result = run(
  [
    'test',
    '-e',
    'APP_ID=' + env.APP_ID,
    path.join(__dirname, 'agency-device-signup.yaml'),
  ],
  12 * 60 * 1000
);
if (result.status === 0) {
  console.log(
    'Verified invited work email, agency owner fields, staff invitation and billing notice, and switching back to owner. No account submitted.'
  );
} else {
  // Never publish device output, text input, screenshots or view hierarchies.
  const stages = [
    'Launch app',
    'welcome-role-agency',
    'Work email and password',
    'registration-email-input',
    'registration-password-input',
    'confirm-password-input',
    'terms-checkbox',
    'first-name-input',
    'last-name-input',
    'role-agency',
    'Letting agency account',
    'Your letting agency',
    'WORK EMAIL',
    'agency-company-input',
    'agency-properties-input',
    'After you verify your email',
    'Join a team',
    'The workspace owner handles billing',
    'Set up an agency',
  ];
  const log = ((result.stdout || '') + (result.stderr || '')).split(/[\r\n]/);
  const completed = stages.filter((label) =>
    log.some((line) => line.includes('COMPLETED') && line.includes(label))
  );
  console.error('Public signup checks completed', completed);
  const tree = run(['hierarchy'], 60000);
  if (tree.status === 0) {
    const labels = [
      ...stages,
      'Create a new Mintenance account',
      'Continue with selected role',
      'Continue to next step',
      'register-error-banner',
      'Passwords do not match',
      'Please accept the terms',
      'First Name',
      'Company name',
      'Properties managed',
      'Screen Error',
      'Save Password',
      'Use Strong Password',
    ];
    console.error(
      'Public controls present',
      labels.filter((label) => tree.stdout.includes(label))
    );
  }
  process.exitCode = 1;
}
