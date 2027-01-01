// No network clients, customer records or secrets exist in this test app.
import { AppState, Linking } from 'react-native';

const sessionId = 'cs_test_offline';
const checkoutUrl = 'https://checkout.stripe.com/c/pay/' + sessionId;
const ends = '2030-01-31T12:00:00Z';
let scenario;
let phase;
let leftApp;
let onVerified;

function requireStep(valid) {
  if (!valid) throw new Error('Unexpected offline trial step');
}

export function resetScenario(next, notify) {
  scenario = next;
  phase = 'free';
  leftApp = false;
  onVerified = notify;
}

export const useAuth = () => ({
  user: {
    id: 'offline-' + scenario,
    role: scenario === 'Landlord' ? 'homeowner' : 'contractor',
  },
});
export const useNavigation = () => ({});
export const goBackSafe = () => {};
export const ScreenHeader = () => null;
export const useTheme = () => ({ colorScheme: 'light' });
export const logger = { warn: () => {} };
export const useStripe = () => ({
  initPaymentSheet: () => requireStep(false),
  presentPaymentSheet: () => requireStep(false),
});

AppState.addEventListener('change', (state) => {
  if (phase === 'away' && state === 'background') leftApp = true;
});

export async function openBrowserAsync(url) {
  requireStep(phase === 'created' && url === checkoutUrl);
  phase = 'away';
  // Android Settings is a separate OS activity on the stock API 34 image.
  // Never navigate to the fixture URL. Automation only presses Back.
  await Linking.openSettings();
  return { type: 'opened' };
}

export const mobileApiClient = {
  async get(route) {
    requireStep(route === '/api/subscriptions/status');
    const active = phase === 'trial' || phase === 'ending';
    const founder = scenario === 'Founder';
    return {
      role: scenario === 'Landlord' ? 'homeowner' : 'contractor',
      earlyAccess: { eligible: founder },
      subscription: active
        ? {
            planType: 'landlord',
            planName: 'Landlord',
            status: 'trial',
            amount: 24.99,
            billingCycle: 'monthly',
            currentPeriodEnd: ends,
            cancelAtPeriodEnd: phase === 'ending',
          }
        : null,
      // Supply an inconsistent countdown to make founder suppression observable.
      trial:
        active || founder ? { isTrialActive: true, daysRemaining: 30 } : null,
    };
  },
  async post(route, data) {
    if (route === '/api/subscriptions/create') {
      requireStep(
        phase === 'free' &&
          scenario !== 'Founder' &&
          data.planType ===
            (scenario === 'Landlord' ? 'landlord' : 'professional') &&
          data.trialCheckout === true &&
          data.billingCycle === 'monthly' &&
          data.reviewChanges === true
      );
      phase = 'created';
      return {
        trialSessionId: sessionId,
        trialCheckoutUrl: checkoutUrl,
        requiresPayment: false,
      };
    }
    if (route === '/api/subscriptions/trial/status') {
      requireStep(
        phase === 'away' &&
          leftApp &&
          AppState.currentState === 'active' &&
          data.sessionId === sessionId
      );
      const complete = scenario === 'Landlord';
      phase = complete ? 'trial' : 'abandoned';
      onVerified(complete ? 'Resume verified' : 'Checkout still open');
      return {
        active: complete,
        status: complete ? 'complete' : 'open',
        trialEnd: complete ? Date.parse(ends) / 1000 : null,
      };
    }
    requireStep(
      route === '/api/subscriptions/cancel' &&
        data.cancelAtPeriodEnd === true &&
        phase === 'trial'
    );
    phase = 'ending';
    return { success: true };
  },
};
