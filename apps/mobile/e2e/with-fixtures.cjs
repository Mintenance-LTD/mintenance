const { spawnSync } = require('node:child_process');

function runAcceptance(args, env, execute = spawnSync) {
  const provisioned = ['HOMEOWNER', 'CONTRACTOR'].every((role) =>
    ['EMAIL', 'PASSWORD'].every((key) =>
      env['MOBILE_E2E_' + role + '_' + key]?.trim()
    )
  );
  if (!provisioned) {
    // Run only the public entry checks for diagnostics. This run must fail
    // the release gate even if those checks succeed.
    console.error(
      '::error::Missing staging test accounts. See apps/mobile/e2e/README.md. Signed-in acceptance is blocked.'
    );
    args = [
      ...args,
      '--testNamePattern=Public authentication',
      '--testPathPattern=auth[.]test[.]ts$',
    ];
  }
  const [command, ...params] = args;
  // Each signed-in suite relies on the same two dashboard checks. Run the
  // auth file first in full CI so one failure doesn't mask dozens of cases
  // or spend an hour signing in again. Never pass a partial run.
  const run = (extra) =>
    execute(command, [...params, ...extra], { env, stdio: 'inherit' });
  if (provisioned && env.MOBILE_E2E_AUTH_FIRST === '1') {
    const auth = run(['--testPathPattern=/auth[.]test[.]ts$']);
    if (auth.error) throw auth.error;
    if (auth.status !== 0) {
      console.error('Authentication failed. Dependent suites have not run.');
      return auth.status ?? 1;
    }
    params.push('--testPathIgnorePatterns=/auth[.]test[.]ts$');
  }
  const result = run([]);
  if (result.error) throw result.error;
  return provisioned ? (result.status ?? 1) : 1;
}

if (require.main === module)
  process.exitCode = runAcceptance(process.argv.slice(2), process.env);
module.exports = { runAcceptance };
