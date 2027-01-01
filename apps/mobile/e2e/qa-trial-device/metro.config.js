// Copied into an independent app. No aliases are installed in the mobile app.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
const modules = path.resolve(__dirname, '../node_modules');
config.watchFolders = [...new Set([...(config.watchFolders || []), modules])];
config.resolver.nodeModulesPaths = [modules];
const aliases = new Map([
  ['@mintenance/shared', 'onboarding.ts'],
  ['@mintenance/api-contracts', 'checkout.ts'],
  ['@mintenance/design-tokens', 'tokens/index.ts'],
  ['@react-navigation/native', 'fixture.js'],
  ['@stripe/stripe-react-native', 'fixture.js'],
  ['expo-web-browser', 'fixture.js'],
  ['../../contexts/AuthContext', 'fixture.js'],
  ['../../utils/mobileApiClient', 'fixture.js'],
  ['../../components/shared', 'fixture.js'],
  ['../../navigation/hooks', 'fixture.js'],
  ['../../utils/logger', 'fixture.js'],
  ['../design-system/theme', 'fixture.js'],
]);
const fallback = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  const local = aliases.get(name);
  if (
    local &&
    context.originModulePath.startsWith(path.join(__dirname, 'src') + path.sep)
  ) {
    return { type: 'sourceFile', filePath: path.join(__dirname, local) };
  }
  return (fallback || context.resolveRequest)(context, name, platform);
};
module.exports = config;
