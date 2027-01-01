import { AppState } from 'react-native';
import { mobileApiClient } from '../../utils/mobileApiClient';

type TrialStatus = {
  active: boolean;
  status: 'open' | 'expired' | 'complete';
  trialEnd: number | null;
};

// iOS resolves on dismissal. Android Custom Tabs resolve on launch, so
// listen before opening to avoid checking a session during checkout.
async function openCheckout(url: string) {
  const WebBrowser = await import('expo-web-browser');
  let onReturn: () => void;
  const returned = new Promise<void>((resolve) => {
    onReturn = resolve;
  });
  const listener = AppState.addEventListener('change', (state) => {
    if (state === 'active') onReturn();
  });
  try {
    const result = await WebBrowser.openBrowserAsync(url);
    if (result.type === 'opened') await returned;
  } finally {
    listener.remove();
  }
}

export async function runHostedTrial(
  url: unknown,
  sessionId: unknown
): Promise<'cancelled' | 'trial-pending' | { trialEnd: number | null }> {
  if (
    typeof url !== 'string' ||
    !url.startsWith('https://checkout.stripe.com/') ||
    typeof sessionId !== 'string' ||
    sessionId.length > 255 ||
    !/^cs_(?:test|live)_[A-Za-z0-9_]+$/.test(sessionId)
  ) {
    throw new Error('Stripe Checkout could not be verified. Please try again.');
  }

  await openCheckout(url);
  // Closing a browser can mean success or abandonment. Only trust the
  // authenticated server check. Never retry checkout creation to check status.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 750));
    try {
      const state = await mobileApiClient.post<TrialStatus>(
        '/api/subscriptions/trial/status',
        { sessionId }
      );
      if (state.status === 'open' || state.status === 'expired')
        return 'cancelled';
      if (state.status === 'complete' && state.active === true) {
        return { trialEnd: state.trialEnd };
      }
    } catch {
      // Payment may be complete even if the status request was interrupted.
    }
  }
  return 'trial-pending';
}
