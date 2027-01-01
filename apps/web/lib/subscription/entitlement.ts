import type { TrialStatus } from '@/lib/services/subscription/TrialService';

type DateValue = string | Date | null | undefined;

function timestamp(value: DateValue): number {
  return value instanceof Date ? value.getTime() : Date.parse(value ?? '');
}

/** The subscription row is authoritative. A delayed webhook must not extend a trial. */
export function hasCurrentPlan(status: string, periodEnd: DateValue): boolean {
  if (status === 'active' && !periodEnd) return true; // Older paid rows without period fields.
  return (
    (status === 'active' || status === 'trial') &&
    timestamp(periodEnd) > Date.now()
  );
}

/** Only an actual subscription trial has a countdown. Signup dates are unrelated. */
export function subscriptionTrial(
  status: string,
  periodStart: DateValue,
  periodEnd: DateValue
): TrialStatus | null {
  const end = timestamp(periodEnd);
  if (status !== 'trial' || !Number.isFinite(end)) return null;
  const start = timestamp(periodStart);
  const remaining = end - Date.now();
  return {
    trialStartedAt: Number.isFinite(start) ? new Date(start) : null,
    trialEndsAt: new Date(end),
    isTrialActive: remaining > 0,
    daysRemaining: Math.max(0, Math.ceil(remaining / 86_400_000)),
    requiresSubscription: remaining <= 0,
  };
}
