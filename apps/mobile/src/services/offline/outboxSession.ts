// One in-memory lease per authentication lifetime. An identical user ID after
// signing in again must never resurrect a worker from a previous session.
export type OutboxLease = { owner: string; signal: AbortSignal };
const listeners = new Set<() => void>();

export function subscribeOutbox(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let controller: AbortController | undefined;
let active: OutboxLease | null = null;

export function setOutboxAccount(owner: string | null, reset = false) {
  if (!reset && (active?.owner ?? null) === owner) return active;
  controller?.abort();
  controller = owner ? new AbortController() : undefined;
  active = owner && controller ? { owner, signal: controller.signal } : null;
  listeners.forEach((listener) => listener());
  return active;
}

export const currentLease = () => active;

export function checkLease(
  lease: OutboxLease | null
): asserts lease is OutboxLease {
  if (!lease || lease !== active || lease.signal.aborted)
    throw new Error('Your sign-in changed. Check your account and try again.');
}
