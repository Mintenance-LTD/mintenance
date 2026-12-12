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
  const result = execute(command, params, { env, stdio: 'inherit' });
  if (result.error) throw result.error;
  return provisioned ? (result.status ?? 1) : 1;
}

if (require.main === module)
  process.exitCode = runAcceptance(process.argv.slice(2), process.env);
module.exports = { runAcceptance };
