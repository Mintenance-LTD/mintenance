import { serverSupabase } from '@/lib/api/supabaseServer';

type Page<T> = { data: T[] | null; error: unknown; count: number | null };
type Trial = {
  user_id: string;
  subscription_id: string;
  started_at: string;
  trial_end: string;
};
type Receipt = { user_id: string; subscription_id: string; paid_at: string };

// Supabase may cap a response below the requested page size. Walk the
// actual returned rows and reject partial or shifting results.
async function* pages<T>(
  size: number,
  read: (first: number, last: number) => PromiseLike<Page<T>>
) {
  let first = 0;
  let total: number | undefined;
  do {
    const { data, error, count } = await read(first, first + size - 1);
    if (
      error ||
      !Array.isArray(data) ||
      count === null ||
      !Number.isSafeInteger(count) ||
      (total !== undefined && count !== total) ||
      first + data.length > count ||
      (!data.length && first < count)
    )
      throw new Error('Incomplete or changing trial conversion data');
    total = count;
    first += data.length;
    if (data.length) yield data;
  } while (first < total);
}

export async function getTrialConversions() {
  const asOf = new Date();
  const cutoff = asOf.toISOString();
  let totalTrials = 0;
  let convertedTrials = 0;
  let lastUser: string | undefined;

  // subscription_trials has one row per user across both account roles.
  // A checkout reservation has no start. Ongoing trials count as starts.
  const trials = pages<Trial>(100, (first, last) =>
    serverSupabase
      .from('subscription_trials')
      .select('user_id,subscription_id,started_at,trial_end', {
        count: 'exact',
      })
      .not('started_at', 'is', null)
      .lte('started_at', cutoff)
      .order('user_id')
      .range(first, last)
  );
  for await (const batch of trials) {
    totalTrials += batch.length;
    const eligible = new Map<string, Trial>();
    for (const trial of batch) {
      const end = Date.parse(trial.trial_end);
      if (
        !trial.user_id ||
        !trial.subscription_id ||
        !(end > Date.parse(trial.started_at))
      )
        throw new Error('Invalid started trial');
      // UUID ordering is stable. A repeated or earlier key indicates that
      // the underlying rows shifted between otherwise equal-sized pages.
      if (lastUser && trial.user_id <= lastUser)
        throw new Error('Trial cohort changed during collection');
      lastUser = trial.user_id;
      if (end <= asOf.getTime()) eligible.set(trial.user_id, trial);
    }
    if (!eligible.size) continue;

    // Both roles write Stripe subscription IDs to invoice_payments. paid_at
    // is the webhook's recorded payment time. Never use row creation time,
    // which can precede a later successful collection of a declined invoice.
    const users = [...eligible.keys()];
    const receipts = pages<Receipt>(500, (first, last) =>
      serverSupabase
        .from('invoice_payments')
        .select('user_id,subscription_id,paid_at', { count: 'exact' })
        .in('user_id', users)
        .eq('status', 'paid')
        .gt('amount_paid', 0)
        .lte('paid_at', cutoff)
        .order('invoice_id')
        .range(first, last)
    );
    for await (const payments of receipts) {
      for (const payment of payments) {
        const trial = eligible.get(payment.user_id);
        if (
          trial &&
          trial.subscription_id === payment.subscription_id &&
          Date.parse(payment.paid_at) >= Date.parse(trial.trial_end)
        ) {
          convertedTrials++;
          eligible.delete(payment.user_id);
        }
      }
    }
  }
  return {
    conversionRate: totalTrials
      ? Math.round((convertedTrials * 10000) / totalTrials) / 100
      : 0,
    totalTrials,
    convertedTrials,
  };
}
