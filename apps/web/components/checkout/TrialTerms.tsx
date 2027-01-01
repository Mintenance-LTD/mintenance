import Link from 'next/link';

export function formatTrialDate(date: Date) {
  return date.toLocaleDateString('en-GB', {
    dateStyle: 'long',
    timeZone: 'Europe/London',
  });
}

export const TRIAL_OFFER =
  'Your first paid plan includes one 30-day free trial. A payment method is required. Unless you cancel before the trial ends, Stripe automatically charges the selected price each month or year.';

export function TrialOffer() {
  return (
    <p className='mb-5 text-sm leading-relaxed'>
      {TRIAL_OFFER}{' '}
      <Link
        href='/terms#subscription-trials'
        className='font-semibold underline'
      >
        Trial and cancellation terms
      </Link>
    </p>
  );
}

export function TrialRenewal({
  end,
  cancelled,
  price,
  interval,
}: {
  end: Date | string | null;
  cancelled: boolean;
  price: string | null;
  interval: 'month' | 'year' | null;
}) {
  const date = end ? new Date(end) : null;
  const when =
    date && Number.isFinite(date.getTime())
      ? ' on ' + formatTrialDate(date)
      : '';
  return (
    <p className='mb-4 rounded-lg bg-teal-50 p-4 text-sm leading-relaxed text-teal-950'>
      {cancelled
        ? 'Renewal cancelled. Your trial ends' +
          when +
          ' without a subscription charge.'
        : 'Your free trial ends' +
          when +
          '. Unless you cancel before then, your plan renews automatically' +
          (price && interval
            ? ' at ' + price + ' per ' + interval
            : ' at the rate agreed at checkout') +
          '.'}
    </p>
  );
}
