import { mobileScheme, resolveMobileScheme } from '../mobileScheme';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { scheme: 'mintenance-staging-beta' } },
}));

it('uses the installed staging beta scheme for native app returns', () => {
  expect(mobileScheme).toBe('mintenance-staging-beta');
  expect(resolveMobileScheme('mintenance-staging')).toBe('mintenance-staging');
  expect(resolveMobileScheme(undefined)).toBe('mintenance');
  expect(resolveMobileScheme('mintenance')).toBe('mintenance');
  expect(resolveMobileScheme('untrusted')).toBe('mintenance');
});
