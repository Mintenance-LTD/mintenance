import { AppState } from 'react-native';
import { watchForegroundAlerts } from '../foregroundAlerts';

const mockInfo = jest.fn();
const mockDismiss = jest.fn();
const mockGet = jest.fn();
const mockRead = jest.fn();
const mockNavigate = jest.fn();
let mockEnabled = true;
let mockChange: (state: string) => void;
jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: (_: string, handler: typeof mockChange) => {
      mockChange = handler;
      return { remove: jest.fn() };
    },
  },
}));
jest.mock('../pushConfig', () => ({
  supportsForegroundFallback: () => mockEnabled,
  needsForegroundFallback: () => mockEnabled,
}));
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: { get: (...args: unknown[]) => mockGet(...args) },
}));
jest.mock('../../../components/ui/Toast/ToastManager', () => ({
  toastManager: {
    info: (...args: unknown[]) => mockInfo(...args),
    dismiss: (...args: unknown[]) => mockDismiss(...args),
  },
}));
jest.mock('../../../navigation/navigationRef', () => ({
  safeNavigate: (...args: unknown[]) => mockNavigate(...args),
}));
jest.mock('../../../config/supabase', () => ({
  supabase: {
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        gte: () => query,
        order: () => query,
        limit: () => query,
        abortSignal: () => mockRead(),
      };
      return query;
    },
  },
}));

function row(type: string) {
  return {
    id: type,
    type,
    user_id: 'owner',
    title: 'Refund confirmed',
    created_at: new Date().toISOString(),
    metadata: {
      etaMinutes: 3,
      expiresAt: Date.now() + 60000,
      jobId: 'job',
      tripId: 'trip',
    },
  };
}
const prefs = { user_id: 'owner', in_app_enabled: true, disabled_types: [] };
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockEnabled = true;
  AppState.currentState = 'active';
  mockGet.mockResolvedValue(prefs);
});
afterEach(() => jest.useRealTimers());

it('shows only the latest estimate for the owner, deduplicates, and ends with the session', async () => {
  mockRead.mockResolvedValue({
    data: [
      { ...row('payment'), user_id: 'other' },
      {
        ...row('contractor_arrived'),
        created_at: new Date(Date.now() - 150000).toISOString(),
      },
      row('contractor_eta'),
      row('contractor_en_route'),
    ],
  });
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(31000);
  expect(mockInfo).toHaveBeenCalledTimes(1);
  expect(mockInfo.mock.calls[0][0]).toContain('3 minutes');
  const { onPress } = mockInfo.mock.calls[0][2];
  onPress();
  expect(mockNavigate).toHaveBeenCalledWith(
    'Main',
    expect.objectContaining({ screen: 'JobsTab' })
  );
  stop();
  onPress();
  expect(mockNavigate).toHaveBeenCalledTimes(1);
});

it('pauses while inactive and dismisses any private banner on sign out', async () => {
  AppState.currentState = 'background';
  mockRead.mockResolvedValue({ data: [row('payment')] });
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(16000);
  expect(mockRead).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  mockChange('active');
  await jest.advanceTimersByTimeAsync(1);
  expect(mockInfo.mock.calls[0][0]).toBe('Refund confirmed');
  stop();
  expect(mockDismiss).toHaveBeenCalledWith('inbox-payment');
});

it('never polls in push-enabled builds', async () => {
  mockEnabled = false;
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(30000);
  stop();
  expect(mockRead).not.toHaveBeenCalled();
});

it('pauses checks when staged remote delivery registers and resumes if permission is revoked', async () => {
  mockRead.mockResolvedValue({ data: [] });
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(1);
  expect(mockRead).toHaveBeenCalledTimes(1);
  mockEnabled = false;
  await jest.advanceTimersByTimeAsync(31000);
  expect(mockRead).toHaveBeenCalledTimes(1);
  mockEnabled = true;
  await jest.advanceTimersByTimeAsync(15000);
  expect(mockRead).toHaveBeenCalledTimes(2);
  stop();
});

it.each([
  { ...prefs, in_app_enabled: false },
  { ...prefs, disabled_types: ['contractor_eta'] },
  { ...prefs, user_id: 'other' },
])('respects disabled or unrelated preferences', async (preferences) => {
  mockRead.mockResolvedValue({ data: [row('contractor_eta')] });
  mockGet.mockResolvedValue(preferences);
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(16000);
  stop();
  expect(mockInfo).not.toHaveBeenCalled();
});
