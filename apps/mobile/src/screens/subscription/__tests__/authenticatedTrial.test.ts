// Use the real mobile API client and its token refresh path. Only the local
// session store, network transport and native browser are test doubles.
import { AppState } from 'react-native';
import { runHostedTrial } from '../hostedTrial';
import { setOutboxAccount } from '../../../services/offline/outboxSession';

const mockSession = jest.fn();
const mockRefresh = jest.fn();
const mockBrowser = jest.fn();
jest.mock('../../../config/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => mockSession(),
      refreshSession: () => mockRefresh(),
      signOut: jest.fn(),
    },
  },
}));
jest.mock('../../../utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: () => mockBrowser(),
}));

function fixtureToken(label: string) {
  const claims = { sub: 'test-owner', session_id: 'test-session', label };
  return (
    'fixture.' +
    Buffer.from(JSON.stringify(claims)).toString('base64url') +
    '.fixture'
  );
}
const original = fixtureToken('original');
const renewed = fixtureToken('renewed');
const checkout = 'https://checkout.stripe.com/c/pay/cs_test_fixture';
const sessionId = 'cs_test_fixture';
const complete = { status: 'complete', active: true, trialEnd: 2051222400 };
const session = (token: string) => ({
  data: { session: { access_token: token } },
  error: null,
});
const originalFetch = global.fetch;

beforeEach(() => {
  setOutboxAccount('test-owner');
  mockSession.mockResolvedValue(session(original));
  mockRefresh.mockResolvedValue(session(renewed));
  global.fetch = jest.fn();
});
afterEach(() => {
  global.fetch = originalFetch;
  setOutboxAccount(null);
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it.each(['Android', 'iOS'])(
  'authenticates %s browser return and refreshes the same account after 401',
  async (platform) => {
    const fetch = jest.mocked(global.fetch);
    fetch
      .mockResolvedValueOnce(
        Response.json({ message: 'Expired' }, { status: 401 })
      )
      .mockResolvedValueOnce(Response.json(complete));
    let change: (state: 'background' | 'active') => void;
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementationOnce((_, listener) => {
        change = listener as typeof change;
        return { remove: jest.fn() };
      });
    mockBrowser.mockImplementationOnce(async () => {
      if (platform === 'iOS') return { type: 'dismiss' };
      change('background');
      change('active');
      return { type: 'opened' };
    });
    expect(await runHostedTrial(checkout, sessionId, jest.fn())).toEqual({
      trialEnd: complete.trialEnd,
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [index, [path, options]] of fetch.mock.calls.entries()) {
      expect(String(path)).toMatch(/\/api\/subscriptions\/trial\/status$/);
      expect(options?.method).toBe('POST');
      expect(options?.body).toBe(JSON.stringify({ sessionId }));
      expect(new Headers(options?.headers).get('authorization')).toBe(
        'Bearer ' + (index === 0 ? original : renewed)
      );
    }
    expect(mockBrowser).toHaveBeenCalledTimes(1);
  }
);
