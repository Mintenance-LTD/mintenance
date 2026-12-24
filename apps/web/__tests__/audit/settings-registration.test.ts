import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { registerFormSchema } from '@/app/register/useRegisterSubmit';
import { registerSchema } from '@/lib/validation/schemas-auth';
import { CUSTOMER_TERMS_VERSION } from '@mintenance/shared';
import {
  fetchPaymentMethods,
  saveProfile,
} from '@/app/settings/_components/settings-api';
import { personName } from '@mintenance/api-contracts';

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));
const request = vi.fn();
beforeEach(() => {
  request.mockReset();
  vi.stubGlobal('fetch', request);
});
afterEach(() => vi.unstubAllGlobals());
it.each([
  '李',
  'Élodie',
  'D’Arcy',
  "O'Brien",
  'Anne-Marie',
  'Иван',
  'अमृता',
  'A\u0301ine',
])('accepts %s consistently at registration', (name) => {
  const payload = {
    email: 'test@example.test',
    password: 'Example-Password1!',
    firstName: name,
    lastName: name,
    role: 'contractor',
  };
  const form = registerFormSchema.parse({
    ...payload,
    acceptTerms: true,
    confirmPassword: payload.password,
  });
  const parsed = registerSchema.parse({
    ...payload,
    termsVersion: CUSTOMER_TERMS_VERSION,
    termsAccepted: true,
  });
  expect(form.firstName).toBe(name.normalize('NFC'));
  expect(form.lastName).toBe(parsed.lastName);
});
it.each(['   ', '<>', '---', 'A\nB', '2', 'A'.repeat(101)])(
  'rejects malformed names %#',
  (name) => {
    expect(personName('First').safeParse(name).success).toBe(false);
  }
);
const profile = {
  first_name: 'Anne',
  last_name: 'Li',
  email: 'test@example.test',
  phone: '01234',
  bio: 'old',
  address: 'old',
  city: 'old',
  postcode: 'old',
  profile_image_url: '',
};
it('only sends deliberate changes, including cleared details', async () => {
  request.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      profile: {
        bio: '',
        city: '',
        phone: null,
        address: null,
        postcode: null,
      },
    }),
  });
  const refresh = vi.fn();
  expect(
    await saveProfile(
      { ...profile, bio: ' ', city: '', postcode: '', phone: '', address: '' },
      'csrf',
      refresh,
      profile
    )
  ).toBe(true);
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
    bio: '',
    city: '',
    phone: null,
    address: null,
    postcode: null,
  });
  expect(refresh).toHaveBeenCalledOnce();
  expect(
    await saveProfile({ ...profile, first_name: '' }, 'csrf', refresh, profile)
  ).toBe(false);
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ success: true, profile }),
  });
  expect(
    await saveProfile({ ...profile, phone: '' }, 'csrf', refresh, profile)
  ).toBe(false);
});
it('distinguishes an empty wallet from an invalid or unavailable payment response', async () => {
  const card = { brand: 'visa', last4: '4242', expMonth: 11, expYear: 2029 };
  const reply = (paymentMethods: unknown[]) => ({
    ok: true,
    json: async () => ({ paymentMethods }),
  });
  request
    .mockResolvedValueOnce(reply([{ id: 'pm', card, isDefault: true }]))
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(
      reply([{ id: 'pm', card: { ...card, expMonth: 0 }, isDefault: false }])
    )
    .mockResolvedValueOnce({ ok: false });
  expect(await fetchPaymentMethods()).toEqual([
    { id: 'pm', isDefault: true, ...card },
  ]);
  expect(await fetchPaymentMethods()).toEqual([]);
  await expect(fetchPaymentMethods()).rejects.toThrow();
  await expect(fetchPaymentMethods()).rejects.toThrow();
});
