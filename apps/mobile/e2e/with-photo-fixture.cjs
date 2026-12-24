// Only the two disposable Detox builds use this wrapper. No Expo config,
// release entrypoint, app route, API response or account is changed.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function withPhotoFixture(env, args, entry, build) {
  const configuration = {
    Linux: 'android.att.release',
    macOS: 'ios.sim.release',
  }[env.RUNNER_OS];
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_WORKFLOW !== 'Mobile App Testing' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    env.EXPO_PUBLIC_ENVIRONMENT !== 'staging' ||
    env.MINTENANCE_AGENCY_DEVICE_QA !== '1' ||
    env.EAS_BUILD ||
    !configuration ||
    JSON.stringify(args) !==
      JSON.stringify([
        'npx',
        'detox',
        'build',
        '-C',
        './e2e/detox.ci.cjs',
        '-c',
        configuration,
      ])
  ) {
    throw new Error('Photo fixture requires an isolated hosted Detox build');
  }
  const source = fs.readFileSync(entry, 'utf8');
  const hook = 'registerRootComponent(App);';
  if (source.split(hook).length !== 2 || source.includes('withPhotoFixture')) {
    throw new Error('Expected the original Expo entrypoint');
  }
  try {
    fs.writeFileSync(
      entry,
      "import { withPhotoFixture } from './e2e/fixtures/PhotoFixture';\n" +
        source.replace(hook, 'registerRootComponent(withPhotoFixture(App));')
    );
    return build();
  } finally {
    fs.writeFileSync(entry, source);
  }
}

if (require.main === module) {
  // Enforce the exact Supabase/relay/API hosts and a Stripe test key too.
  require('./detox.ci.cjs');
  const [command, ...args] = process.argv.slice(2);
  const result = withPhotoFixture(
    process.env,
    [command, ...args],
    path.resolve(__dirname, '../index.ts'),
    () => spawnSync(command, args, { stdio: 'inherit' })
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
module.exports = { withPhotoFixture };
