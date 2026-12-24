import { Alert } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { useSubscribeMutation } from '../queries';
import { CONTRACTOR_PLANS, HOMEOWNER_PLANS } from '../plans';
const mockPost = jest.fn(),
  mockGet = jest.fn(),
  mockInit = jest.fn(),
  mockPresent = jest.fn();
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    post: (...args: unknown[]) => mockPost(...args),
    get: (...args: unknown[]) => mockGet(...args),
  },
}));
jest.mock('@tanstack/react-query', () => ({
  useMutation: (config: unknown) => config,
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));
jest.mock('@stripe/stripe-react-native', () => ({
  useStripe: () => ({
    initPaymentSheet: mockInit,
    presentPaymentSheet: mockPresent,
  }),
}));
jest.mock('../../../utils/logger', () => ({ logger: { warn: jest.fn() } }));
const order = {
  subscriptionId: 'order',
  requiresPayment: true,
  paymentSheet: {
    clientSecret: 'fixture',
    customerId: 'cus',
    ephemeralKeySecret: 'eph',
  },
};
const invoice = {
  clientSecret: 'fixture',
  invoiceId: 'test',
  duePence: 1800,
  taxPence: 0,
  plan: 'Professional',
  interval: 'month',
  renewsAt: 2051222400,
  recurringPence: 2900,
  adjustment: true,
};
const exercise = async () => {
  const { result } = renderHook(() => useSubscribeMutation());
  const mutation = result.current as unknown as {
    mutationFn: (plan: string) => Promise<string>;
    onSuccess: (outcome: string) => void;
  };
  const outcome = await mutation.mutationFn('professional');
  mutation.onSuccess(outcome);
  return outcome;
};
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .spyOn(Alert, 'alert')
    .mockImplementation((_, __, buttons) => buttons?.[1]?.onPress?.());
  mockPost.mockResolvedValue(order);
  mockGet.mockResolvedValue(invoice);
  mockInit.mockResolvedValue({});
  mockPresent.mockResolvedValue({});
});
afterEach(() => jest.restoreAllMocks());
it('uses the same paid product ids as the API', () => {
  expect(
    [...HOMEOWNER_PLANS, ...CONTRACTOR_PLANS]
      .filter((p) => p.price)
      .map((p) => p.id)
  ).toEqual(['landlord', 'agency', 'professional', 'enterprise']);
});
it('shows the invoice first and cannot report success on dismissal', async () => {
  mockPresent.mockResolvedValue({ error: { code: 'Canceled' } });
  expect(await exercise()).toBe('cancelled');
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Review subscription',
    expect.stringMatching(/£18.00.*£29.00 per month/),
    expect.anything(),
    expect.anything()
  );
});
it('declining an adjustment aborts before the provider update', async () => {
  const review = {
    ...invoice,
    priceId: 'price',
    itemId: 'item',
    prorationDate: 1999999999,
  };
  mockPost.mockResolvedValueOnce({ requiresReview: true, review });
  jest
    .spyOn(Alert, 'alert')
    .mockImplementationOnce((_, __, buttons) => buttons?.[0]?.onPress?.());
  expect(await exercise()).toBe('cancelled');
  expect(mockPost).toHaveBeenCalledTimes(1);
  expect(mockInit).not.toHaveBeenCalled();
});
it('rejects changed invoices and never caches a secret in mutation results', async () => {
  mockGet.mockResolvedValueOnce({ ...invoice, clientSecret: 'different' });
  await expect(exercise()).rejects.toThrow('invoice has changed');
  expect(mockInit).not.toHaveBeenCalled();
  expect(await exercise()).toBe('submitted');
});
