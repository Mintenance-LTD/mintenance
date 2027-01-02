import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SubscriptionScreen } from '../SubscriptionScreen';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockOpen = jest.fn();
let mockRole = 'homeowner';
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'test-owner', role: mockRole } }),
}));
jest.mock('../../../components/shared', () => ({ ScreenHeader: () => null }));
jest.mock('../../../navigation/hooks', () => ({ goBackSafe: jest.fn() }));
jest.mock('../../../hooks/useOnboardingTheme', () => ({
  useOnboardingTokens: () => ({ font: {} }),
}));
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockOpen(...args),
}));
jest.mock('@stripe/stripe-react-native', () => ({ useStripe: () => ({}) }));

const checkout = {
  trialCheckoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_example',
  trialSessionId: 'cs_test_example',
};
const periodEnd = '2030-01-31T12:00:00Z';
const trialStatus = {
  role: 'homeowner',
  subscription: {
    planType: 'landlord',
    planName: 'Landlord',
    billingCycle: 'monthly',
    amount: 24.99,
    status: 'trial',
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: false,
  },
  trial: { isTrialActive: true, daysRemaining: 30 },
};

function renderScreen(agency = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SubscriptionScreen
        route={agency ? { params: { focus: 'agency' } } : undefined}
      />
    </QueryClientProvider>
  );
}

function pressAlert(action: string) {
  const calls = jest.mocked(Alert.alert).mock.calls;
  const button = calls[calls.length - 1]?.[2]?.find((b) => b.text === action);
  expect(button?.onPress).toBeDefined();
  act(() => button?.onPress?.());
}

beforeEach(() => {
  mockRole = 'homeowner';
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockGet.mockResolvedValue({ role: mockRole, subscription: null });
  mockOpen.mockResolvedValue({ type: 'dismiss' });
});
afterEach(() => {
  jest.restoreAllMocks();
  mockGet.mockReset();
  mockPost.mockReset();
  mockOpen.mockReset();
});

it('explains per-property Agency access and the web PDF without promising bulk posting', async () => {
  const ui = renderScreen();
  await ui.findByText('Unlimited properties');
  expect(
    ui.getByText(/10 team members per property, including pending invites/i)
  ).toBeTruthy();
  expect(
    ui.getByText(/admin, manager or viewer access per property/i)
  ).toBeTruthy();
  expect(
    ui.getByText('Portfolio compliance summary (PDF) on the web')
  ).toBeTruthy();
  expect(
    ui.queryByText(/bulk job|bulk compliance|activity audit|dedicated support/i)
  ).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
});

it('reviews the Landlord offer, refreshes the confirmed trial and cancels renewal in the app', async () => {
  mockGet
    .mockResolvedValueOnce({ role: 'homeowner', subscription: null })
    .mockResolvedValueOnce(trialStatus)
    .mockResolvedValueOnce({
      ...trialStatus,
      subscription: { ...trialStatus.subscription, cancelAtPeriodEnd: true },
    });
  mockPost
    .mockResolvedValueOnce(checkout)
    .mockResolvedValueOnce({
      active: true,
      status: 'complete',
      trialEnd: Date.parse(periodEnd) / 1000,
    })
    .mockResolvedValueOnce({ success: true });

  const ui = renderScreen();
  const buttons = await ui.findAllByText('Review offer');
  fireEvent.press(buttons[0]!);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Review Landlord',
    expect.stringMatching(/£0 for 30 days.*£24\.99 per month automatically/),
    expect.anything()
  );
  expect(mockPost).not.toHaveBeenCalled();
  pressAlert('Continue');
  await ui.findByText('30 days remaining in trial');
  expect(mockPost).toHaveBeenNthCalledWith(
    1,
    '/api/subscriptions/create',
    expect.objectContaining({ planType: 'landlord', trialCheckout: true }),
    expect.objectContaining({ signal: expect.anything(), retries: 0 })
  );
  expect(mockOpen).toHaveBeenCalledWith(checkout.trialCheckoutUrl);
  expect(mockPost).toHaveBeenNthCalledWith(
    2,
    '/api/subscriptions/trial/status',
    {
      sessionId: checkout.trialSessionId,
    },
    expect.objectContaining({ signal: expect.anything(), retries: 0 })
  );
  expect(ui.getByText('First charge on 31/01/2030')).toBeTruthy();
  expect(ui.queryByText('Review offer')).toBeNull();
  fireEvent.press(ui.getByText('Cancel Subscription'));
  expect(mockPost).toHaveBeenCalledTimes(2);
  pressAlert('Cancel');
  await ui.findByText('Ends on 31/01/2030');
  expect(mockPost).toHaveBeenLastCalledWith('/api/subscriptions/cancel', {
    cancelAtPeriodEnd: true,
  });
  expect(ui.queryByText('Cancel Subscription')).toBeNull();
  expect(ui.queryByText(/First charge/)).toBeNull();
});

it('shows only Agency at owner setup, waits for consent and unlocks the return only after confirmation', async () => {
  mockGet
    .mockResolvedValueOnce({ role: 'homeowner', subscription: null })
    .mockResolvedValue({
      ...trialStatus,
      subscription: {
        ...trialStatus.subscription,
        planName: 'Agency',
        planType: 'agency',
        amount: 49.99,
      },
    });
  mockPost.mockResolvedValueOnce(checkout).mockResolvedValueOnce({
    active: true,
    status: 'complete',
    trialEnd: Date.parse(periodEnd) / 1000,
  });
  const ui = renderScreen(true);
  const review = await ui.findByText('Review offer');
  expect(ui.queryByText('Landlord')).toBeNull();
  expect(ui.queryByText('Continue to agency workspace')).toBeNull();
  expect(mockOpen).not.toHaveBeenCalled();
  fireEvent.press(review);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Review Agency',
    expect.stringMatching(/£0 for 30 days.*£49\.99 per month automatically/),
    expect.anything()
  );
  expect(mockPost).not.toHaveBeenCalled();
  pressAlert('Continue');
  await ui.findByText('Continue to agency workspace');
  expect(mockPost.mock.calls[0]?.[1]).toMatchObject({
    planType: 'agency',
    trialCheckout: true,
  });
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mockPost).toHaveBeenCalledTimes(2);
});

it('preserves founder access on the agency setup route', async () => {
  mockGet.mockResolvedValue({
    role: 'homeowner',
    earlyAccess: { eligible: true },
    subscription: null,
  });
  const ui = renderScreen(true);
  await ui.findByText('Continue to agency workspace');
  expect(ui.queryByText('Review offer')).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
});

it('keeps the free plan after a contractor closes an unfinished checkout', async () => {
  mockRole = 'contractor';
  mockGet.mockResolvedValue({ role: mockRole, subscription: null });
  mockPost.mockResolvedValueOnce(checkout).mockResolvedValueOnce({
    active: false,
    status: 'open',
    trialEnd: null,
  });
  const ui = renderScreen();
  fireEvent.press((await ui.findAllByText('Review offer'))[0]!);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Review Professional',
    expect.stringMatching(/£0 for 30 days.*£29\.00 per month automatically/),
    expect.anything()
  );
  pressAlert('Continue');
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(ui.queryByText(/days remaining in trial/)).toBeNull();
  expect(ui.queryByText('Cancel Subscription')).toBeNull();
  expect(await ui.findAllByText('Review offer')).toHaveLength(2);
});

it('rechecks the same checkout after an interrupted authenticated verification', async () => {
  mockGet
    .mockResolvedValueOnce({ role: 'homeowner', subscription: null })
    .mockResolvedValueOnce({ role: 'homeowner', subscription: null })
    .mockResolvedValueOnce(trialStatus);
  mockPost
    .mockResolvedValueOnce(checkout)
    .mockRejectedValueOnce({ statusCode: 401 })
    .mockResolvedValueOnce({
      active: true,
      status: 'complete',
      trialEnd: Date.parse(periodEnd) / 1000,
    });
  const ui = renderScreen();
  fireEvent.press((await ui.findAllByText('Review offer'))[0]!);
  pressAlert('Continue');
  const retry = await ui.findByText('Check status');
  expect(ui.queryByText('Review offer')).toBeNull();
  expect(ui.queryByText(/First charge/)).toBeNull();
  expect(mockPost).toHaveBeenCalledTimes(2);
  fireEvent.press(retry);
  await ui.findByText('30 days remaining in trial');
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mockPost.mock.calls.map(([path]) => path)).toEqual([
    '/api/subscriptions/create',
    '/api/subscriptions/trial/status',
    '/api/subscriptions/trial/status',
  ]);
  expect(mockPost.mock.calls[2][1]).toEqual({
    sessionId: checkout.trialSessionId,
  });
});

it.each(['homeowner', 'contractor'])(
  'protects a founding %s from new checkout offers',
  async (role) => {
    mockRole = role;
    mockGet.mockResolvedValue({
      role,
      subscription: null,
      trial: { isTrialActive: true, daysRemaining: 30 },
      earlyAccess: { eligible: true },
    });
    const ui = renderScreen();
    await ui.findByText('Your early-user benefits are active');
    expect(ui.queryByText(/days remaining in trial/)).toBeNull();
    expect(ui.queryByText('Review offer')).toBeNull();
    expect(ui.queryByText('Available Plans')).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockOpen).not.toHaveBeenCalled();
  }
);
