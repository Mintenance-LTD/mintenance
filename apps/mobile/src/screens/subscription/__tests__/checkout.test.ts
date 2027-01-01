import { Alert, AppState } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { useSubscribeMutation } from '../queries';
import { CONTRACTOR_PLANS, HOMEOWNER_PLANS } from '../plans';
import { handleSubscribePress } from '../handleSubscribe';
const mockPost = jest.fn(),
  mockGet = jest.fn(),
  mockInit = jest.fn(),
  mockBrowser = jest.fn(),
  mockInvalidate = jest.fn(),
  mockPresent = jest.fn();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockBrowser(...args),
}));
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    post: (...args: unknown[]) => mockPost(...args),
    get: (...args: unknown[]) => mockGet(...args),
  },
}));
jest.mock('@tanstack/react-query', () => ({
  useMutation: (config: unknown) => config,
  useQueryClient: () => ({ invalidateQueries: mockInvalidate }),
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
const exercise = async (plan = 'professional') => {
  const { result } = renderHook(() => useSubscribeMutation());
  type Outcome = string | { trialEnd: number | null };
  const mutation = result.current as unknown as {
    mutationFn: (plan: string) => Promise<Outcome>;
    onSuccess: (outcome: Outcome) => void;
  };
  const outcome = await mutation.mutationFn(plan);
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
  mockBrowser.mockResolvedValue({ type: 'cancel' });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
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

const checkout = {
  trialCheckoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_example',
  trialSessionId: 'cs_test_example',
  requiresPayment: false,
};
const complete = { active: true, status: 'complete', trialEnd: 2051222400 };
const boundedRequest = expect.objectContaining({
  signal: expect.anything(),
  retries: 0,
});

it('explains the selected first paid plan and continues without a saved card', () => {
  const onSubscribe = jest.fn();
  handleSubscribePress({
    plan: HOMEOWNER_PLANS[1]!,
    showTrialOffer: true,
    onSubscribe,
  });
  expect(Alert.alert).toHaveBeenCalledWith(
    'Review Landlord',
    expect.stringMatching(
      /first paid plan and you qualify.*£0 for 30 days.*payment method.*£24.99 per month automatically.*Cancel/
    ),
    expect.anything()
  );
  expect(onSubscribe).toHaveBeenCalledWith('landlord');
});

it('does not request a card or a trial on a free plan', async () => {
  mockPost.mockResolvedValueOnce({
    success: true,
    subscriptionId: null,
    requiresPayment: false,
  });
  expect(await exercise('free')).toBe('active');
  expect(mockPost.mock.calls[0][1]).not.toHaveProperty('trialCheckout');
  expect(mockBrowser).not.toHaveBeenCalled();
});

it('verifies a hosted trial after closing the browser, without using PaymentSheet', async () => {
  mockPost.mockResolvedValueOnce(checkout).mockResolvedValueOnce(complete);
  expect(await exercise()).toEqual({ trialEnd: complete.trialEnd });
  expect(mockPost).toHaveBeenNthCalledWith(
    1,
    '/api/subscriptions/create',
    expect.objectContaining({
      planType: 'professional',
      trialCheckout: true,
      billingCycle: 'monthly',
    }),
    boundedRequest
  );
  expect(mockBrowser).toHaveBeenCalledWith(checkout.trialCheckoutUrl);
  expect(mockPost).toHaveBeenNthCalledWith(
    2,
    '/api/subscriptions/trial/status',
    {
      sessionId: checkout.trialSessionId,
    },
    boundedRequest
  );
  expect(mockInit).not.toHaveBeenCalled();
  expect(mockInvalidate).toHaveBeenCalledWith({
    queryKey: ['subscription-status'],
  });
  expect(Alert.alert).toHaveBeenCalledWith(
    'Trial confirmed',
    expect.stringContaining('cancel before')
  );
});

it('does not promise a new trial or charge when the subscription has changed', async () => {
  mockPost.mockResolvedValueOnce(checkout).mockResolvedValueOnce({
    ...complete,
    trialEnd: null,
  });
  expect(await exercise()).toEqual({ trialEnd: null });
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Subscription updated',
    'Check your current plan for details.'
  );
});

it.each(['open', 'expired'])(
  'never grants a trial when the server reports an %s checkout',
  async (status) => {
    mockPost
      .mockResolvedValueOnce(checkout)
      .mockResolvedValueOnce({ ...complete, status });
    expect(await exercise()).toBe('cancelled');
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(mockInvalidate).toHaveBeenCalled();
  }
);

it('checks Android checkout after returning to the app and releases the listener', async () => {
  const remove = jest.fn();
  let onState: (state: 'active' | 'background') => void;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementationOnce((_, handler) => {
      onState = handler as typeof onState;
      return { remove };
    });
  mockPost.mockResolvedValueOnce(checkout).mockResolvedValueOnce(complete);
  mockBrowser.mockImplementationOnce(async () => {
    setTimeout(() => {
      expect(mockPost).toHaveBeenCalledTimes(1);
      onState('background');
      onState('active');
    }, 0);
    return { type: 'opened' };
  });
  expect(await exercise()).toEqual({ trialEnd: complete.trialEnd });
  expect(remove).toHaveBeenCalledTimes(1);
});

it('only retries verification while confirmation is outstanding', async () => {
  mockPost
    .mockResolvedValueOnce(checkout)
    .mockResolvedValueOnce({ ...complete, active: false })
    .mockResolvedValueOnce(complete);
  expect(await exercise()).toEqual({ trialEnd: complete.trialEnd });
  expect(mockPost.mock.calls.slice(1)).toEqual([
    [
      '/api/subscriptions/trial/status',
      { sessionId: checkout.trialSessionId },
      boundedRequest,
    ],
    [
      '/api/subscriptions/trial/status',
      { sessionId: checkout.trialSessionId },
      boundedRequest,
    ],
  ]);
});

it('allows a long Android checkout and handles return before the launch promise settles', async () => {
  jest.useFakeTimers();
  const state = jest.replaceProperty(AppState, 'currentState', 'active');
  let onState: (state: 'active' | 'background') => void;
  const remove = jest.fn();
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementationOnce((_, handler) => {
      onState = handler as typeof onState;
      return { remove };
    });
  mockPost.mockResolvedValueOnce(checkout).mockResolvedValueOnce(complete);
  mockBrowser.mockImplementationOnce(async () => {
    state.replaceValue('background');
    onState('background');
    await new Promise((resolve) => setTimeout(resolve, 61 * 60_000));
    return { type: 'opened' };
  });
  const check = exercise();
  await jest.advanceTimersByTimeAsync(60 * 60_000);
  expect(mockPost).toHaveBeenCalledTimes(1);
  state.replaceValue('active');
  onState!('active');
  await jest.advanceTimersByTimeAsync(60_000);
  expect(await check).toEqual({ trialEnd: complete.trialEnd });
  expect(remove).toHaveBeenCalledTimes(1);
});

it('does not trust an Android active event without leaving the app', async () => {
  jest.useFakeTimers();
  const remove = jest.fn();
  let onState: (state: 'active') => void;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementationOnce((_, handler) => {
      onState = handler as typeof onState;
      return { remove };
    });
  mockPost.mockResolvedValueOnce(checkout);
  mockBrowser.mockImplementationOnce(async () => {
    onState('active');
    return { type: 'opened' };
  });
  const check = exercise();
  await jest.advanceTimersByTimeAsync(15_001);
  expect(await check).toBe('trial-pending');
  expect(mockPost).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(1);
});

it('waits for the iOS browser to close even after an external app switch', async () => {
  jest.useFakeTimers();
  let onState: (state: 'active' | 'background') => void;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementationOnce((_, handler) => {
      onState = handler as typeof onState;
      return { remove: jest.fn() };
    });
  mockPost
    .mockResolvedValueOnce(checkout)
    .mockResolvedValueOnce({ status: 'open', active: false });
  mockBrowser.mockImplementationOnce(async () => {
    onState('background');
    onState('active');
    await new Promise((resolve) => setTimeout(resolve, 2 * 60_000));
    return { type: 'cancel' };
  });
  const check = exercise();
  await jest.advanceTimersByTimeAsync(60_000);
  expect(mockPost).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(60_000);
  expect(await check).toBe('cancelled');
  expect(Alert.alert).not.toHaveBeenCalled();
});

it('releases the listener when the native browser stops responding', async () => {
  jest.useFakeTimers();
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockReturnValueOnce({ remove });
  mockPost.mockResolvedValueOnce(checkout);
  mockBrowser.mockReturnValueOnce(new Promise(() => {}));
  const check = exercise();
  await jest.advanceTimersByTimeAsync(24 * 60 * 60_000);
  expect(await check).toBe('trial-pending');
  expect(remove).toHaveBeenCalledTimes(1);
  expect(mockPost).toHaveBeenCalledTimes(1);
});

it('aborts a stalled verification without retrying creation or claiming activation', async () => {
  jest.useFakeTimers();
  mockPost
    .mockResolvedValueOnce(checkout)
    .mockReturnValueOnce(new Promise(() => {}));
  const check = exercise();
  await jest.advanceTimersByTimeAsync(30_001);
  expect(await check).toBe('trial-pending');
  expect(mockPost).toHaveBeenCalledTimes(2);
  expect(mockPost.mock.calls[1][2].signal.aborted).toBe(true);
});

it('does not issue a second create after the first request hangs', async () => {
  jest.useFakeTimers();
  mockPost.mockReturnValueOnce(new Promise(() => {}));
  const failed = expect(exercise()).rejects.toThrow(
    'Refresh your subscription'
  );
  await jest.advanceTimersByTimeAsync(60_001);
  await failed;
  expect(mockPost).toHaveBeenCalledTimes(1);
  expect(mockPost.mock.calls[0][2].signal.aborted).toBe(true);
  expect(mockBrowser).not.toHaveBeenCalled();
});

it('refreshes without claiming activation if the status service remains unavailable', async () => {
  mockPost
    .mockResolvedValueOnce(checkout)
    .mockRejectedValue(new Error('Offline'));
  expect(await exercise()).toBe('trial-pending');
  expect(mockPost).toHaveBeenCalledTimes(4);
  expect(mockBrowser).toHaveBeenCalledTimes(1);
  expect(mockInvalidate).toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Checking trial status',
    expect.stringContaining('Pull down to refresh')
  );
});

it.each([
  { trialCheckoutUrl: 'http://checkout.stripe.com/pay' },
  { trialCheckoutUrl: 'https://checkout.stripe.com.invalid/pay' },
  { trialCheckoutUrl: 'https://checkout.stripe.com@invalid.com/pay' },
  { trialCheckoutUrl: undefined },
  { trialSessionId: 'not_a_session' },
  { trialSessionId: 'cs_test_' },
  { trialSessionId: undefined },
])('rejects untrusted or partial trial checkout details', async (invalid) => {
  mockPost.mockResolvedValueOnce({ ...checkout, ...invalid });
  await expect(exercise()).rejects.toThrow('could not be verified');
  expect(mockBrowser).not.toHaveBeenCalled();
  expect(mockPost).toHaveBeenCalledTimes(1);
  expect(Alert.alert).not.toHaveBeenCalled();
});
