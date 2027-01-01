// Expo prebuild owns only the disposable project at the repository root.
const fs = require('node:fs');
const path = require('node:path');
const repo = path.resolve(__dirname, '../../../..');
if (
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  process.env.RUNNER_OS !== 'Linux' ||
  process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
  process.env.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
  process.env.GITHUB_REF !== 'refs/heads/qa/trial-20270101' ||
  process.env.MINTENANCE_TRIAL_DEVICE_QA !== '1' ||
  process.env.GITHUB_WORKSPACE !== repo ||
  process.cwd() !== repo
) {
  throw new Error(
    'Only the opt-in Android trial job may prepare this fixture.'
  );
}

const project = path.join(repo, 'trial-device-qa');
fs.mkdirSync(project);
const copy = (from, to) =>
  fs.cpSync(from, path.join(project, to), {
    recursive: true,
    filter: (source) => path.basename(source) !== '__tests__',
  });
const json = (file, value) =>
  fs.writeFileSync(path.join(project, file), JSON.stringify(value, null, 2));

// Copy the real screen, query hooks, checkout controller, plan data and UI.
// Omit the real API, sign-in, Stripe, logging and application entry modules.
for (const file of [
  'screens/subscription',
  'components/ui/Badge',
  'components/ui/Button.tsx',
  'config/mobileScheme.ts',
  'theme/index.ts',
  'theme/darkModeState.ts',
  'design-system/mint-editorial.ts',
  'hooks/useOnboardingTheme.ts',
]) {
  copy(path.join(repo, 'apps/mobile/src', file), 'src/' + file);
}
copy(path.join(repo, 'packages/design-tokens/src'), 'tokens');
copy(
  path.join(repo, 'packages/api-contracts/src/subscription-checkout.ts'),
  'checkout.ts'
);
copy(path.join(repo, 'packages/shared/src/onboarding.ts'), 'onboarding.ts');
for (const file of ['fixture.js', 'index.jsx', 'metro.config.js']) {
  copy(path.join(__dirname, file), file);
}

// Keep native autolinking small. Use only the already installed lockfile versions.
const dependencies = {};
for (const name of [
  'expo',
  'expo-asset',
  'expo-constants',
  'expo-font',
  'expo-keep-awake',
  'react',
  'react-native',
  'react-native-safe-area-context',
  '@expo/vector-icons',
  '@tanstack/react-query',
  'zod',
]) {
  dependencies[name] = require(
    require.resolve(name + '/package.json', {
      paths: [repo],
    })
  ).version;
}
json('package.json', {
  name: 'trial-device-qa',
  version: '1.0.0',
  private: true,
  main: './index.jsx',
  dependencies,
});
json('app.json', {
  expo: {
    name: 'Offline Trial QA',
    slug: 'trial-device-qa',
    version: '1.0.0',
    platforms: ['android'],
    updates: { enabled: false },
    android: {
      package: 'com.mintenance.qa.trialdevice',
      blockedPermissions: ['android.permission.INTERNET'],
    },
  },
});
