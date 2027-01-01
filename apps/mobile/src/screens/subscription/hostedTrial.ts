import { AppState } from 'react-native';
import { mobileApiClient } from '../../utils/mobileApiClient';

type TrialStatus = {
  active: boolean;
  status: 'open' | 'expired' | 'complete';
  trialEnd: number | null;
};

// Human checkout and network requests have very different lifetimes. Avoid
// keeping an orphaned listener beyond the normal lifetime of a Checkout
// session. Never dismiss the user's browser or expire a session from here.
const CHECKOUT_WINDOW_MS = 24 * 60 * 60 * 1000;
const VERIFY_WINDOW_MS = 30_000;

// Bound the entire call, including session restoration and token refresh.
// The transport timeout alone doesn't cover those waits.
export async function postSubscription<T>(
  path: string,
  body: unknown,
  budgetMs = 60_000
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          'The request timed out. Refresh your subscription before trying again.'
        )
      );
      controller.abort();
    }, budgetMs);
  });
  try {
    return await Promise.race([
      mobileApiClient.post<T>(path, body, {
        signal: controller.signal,
        retries: 0,
      }),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// iOS resolves on dismissal. Android Custom Tabs resolve on launch, so
// listen before opening to avoid checking a session during checkout.
async function openCheckout(url: string) {
  const WebBrowser = await import('expo-web-browser');
  let onReturn: (returned: boolean) => void;
  const returned = new Promise<boolean>((resolve) => {
    onReturn = resolve;
  });
  let leftApp = false;
  const listener = AppState.addEventListener('change', (state) => {
    if (state === 'background') leftApp = true;
    if (state === 'active' && leftApp) onReturn(true);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let launchCheck: ReturnType<typeof setTimeout> | undefined;
  const interrupted = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), CHECKOUT_WINDOW_MS);
  });
  try {
    const result = await Promise.race([
      WebBrowser.openBrowserAsync(url),
      interrupted,
    ]);
    if (!result || result.type === 'locked') return false;
    if (result.type !== 'opened') return true;
    // A failed handoff or a missed lifecycle event can leave us in the
    // foreground. Offer an explicit status check instead of assuming success.
    launchCheck = setTimeout(() => {
      if (AppState.currentState === 'active') onReturn(false);
    }, 15_000);
    return (await Promise.race([returned, interrupted])) === true;
  } catch {
    // Native errors may include a private Checkout URL. Never display it.
    return false;
  } finally {
    clearTimeout(timer);
    clearTimeout(launchCheck);
    listener.remove();
  }
}

type TrialOutcome = 'cancelled' | 'trial-pending' | { trialEnd: number | null };

export async function runHostedTrial(
  url: unknown,
  sessionId: unknown,
  remember: (sessionId: string) => void
): Promise<TrialOutcome> {
  if (
    typeof url !== 'string' ||
    !url.startsWith('https://checkout.stripe.com/') ||
    typeof sessionId !== 'string' ||
    sessionId.length > 255 ||
    !/^cs_(?:test|live)_[A-Za-z0-9_]+$/.test(sessionId)
  ) {
    throw new Error('Stripe Checkout could not be verified. Please try again.');
  }

  remember(sessionId);
  if (!(await openCheckout(url))) return 'trial-pending';
  return verifyHostedTrial(sessionId);
}

export async function verifyHostedTrial(
  sessionId: string
): Promise<TrialOutcome> {
  // Closing a browser can mean success or abandonment. Only trust the
  // authenticated server check. Never retry checkout creation to check status.
  const deadline = Date.now() + VERIFY_WINDOW_MS;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 750));
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const state = await postSubscription<TrialStatus>(
        '/api/subscriptions/trial/status',
        { sessionId },
        remaining
      );
      if (state.status === 'open' || state.status === 'expired')
        return 'cancelled';
      if (state.status === 'complete' && state.active === true) {
        return { trialEnd: state.trialEnd };
      }
    } catch (error) {
      // Payment may be complete even if the status request was interrupted.
      // The API client already handles token refresh. Do not retry an
      // ownership failure or continue polling through a rate limit.
      const status = (error as { statusCode?: number } | null)?.statusCode;
      if (status && status >= 400 && status < 500) break;
      if (Date.now() >= deadline) break;
    }
  }
  return 'trial-pending';
}
