import { newPasswordEncodingError } from '../validators';

describe('new password byte limit', () => {
  it.each(['a'.repeat(72), 'é'.repeat(36), '🔑'.repeat(18), '%20'.repeat(24)])(
    'allows 72 bytes without normalising the input',
    (password) => expect(newPasswordEncodingError(password)).toBeUndefined()
  );
  it.each([
    'a'.repeat(73),
    'é'.repeat(37),
    '🔑'.repeat(18) + '!',
    'a\0b',
    '\uD800',
  ])('blocks an overlong or invalid credential', (password) =>
    expect(newPasswordEncodingError(password)).toBeDefined()
  );
});
