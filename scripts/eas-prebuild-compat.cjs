const { execFileSync } = require('node:child_process');

if (require.main === module) {
  // EAS runs Expo prebuild before its post-install hook. Preload only for the
  // Expo prebuild process, after dependencies exist, with npm scripts disabled.
  const options = [process.env.NODE_OPTIONS, `--require ${JSON.stringify(__filename)}`]
    .filter(Boolean)
    .join(' ');
  execFileSync('set-env', ['NODE_OPTIONS', options], { stdio: 'inherit' });
} else if (
  process.argv[2] === 'prebuild' &&
  /[\\/](?:expo[\\/]bin[\\/]cli|\.bin[\\/]expo)$/.test(process.argv[1] ?? '')
) {
  require('./apply-security-patches.cjs').applyPatches();
  console.log('Prepared Expo archive compatibility before prebuild.');
}
