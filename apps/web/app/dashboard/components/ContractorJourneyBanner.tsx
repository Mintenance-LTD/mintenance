'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight, Navigation } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { HomeJourney } from '@mintenance/api-contracts';

type Props = {
  ownerId: string;
  activeJobs: ReadonlyArray<{ id: string; status: string }>;
};

function subscribeVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

const isVisible = () => document.visibilityState === 'visible';

export function ContractorJourneyBanner({ ownerId, activeJobs }: Props) {
  const visible = useSyncExternalStore(
    subscribeVisibility,
    isVisible,
    () => false
  );
  const jobIds = activeJobs
    .filter(({ status }) => status === 'assigned' || status === 'in_progress')
    .map(({ id }) => id);
  if (!visible || !ownerId || !jobIds.length) return null;
  return <JourneyNotice ownerId={ownerId} jobIds={jobIds} />;
}

function JourneyNotice({
  ownerId,
  jobIds,
}: {
  ownerId: string;
  jobIds: string[];
}) {
  const { data: trip, isError } = useQuery({
    queryKey: ['dashboard', 'travel', ownerId, jobIds],
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/jobs/travel', {
        cache: 'no-store',
        signal,
      });
      if (!response.ok) return null;
      const { journey }: { journey: HomeJourney | null } =
        await response.json();
      if (!journey || !jobIds.includes(journey.jobId)) return null;

      // Discard both sets of coordinates before React Query caches the result.
      const minutes = journey.position?.etaMinutes;
      const expiry = journey.position?.expiresAt;
      const eta =
        typeof minutes === 'number' &&
        Number.isInteger(minutes) &&
        minutes > 0 &&
        minutes <= 240 &&
        typeof expiry === 'number' &&
        expiry > Date.now()
          ? { minutes, expiresAt: Math.min(expiry, Date.now() + 90_000) }
          : null;
      return { jobId: journey.jobId, title: journey.title, eta };
    },
  });

  if (isError || !trip) return null;
  return (
    <Link
      href={`/jobs/${encodeURIComponent(trip.jobId)}`}
      prefetch={false}
      className='mb-6 flex items-center gap-3 rounded-2xl border border-teal-200 bg-teal-50 p-4 text-teal-950 hover:border-teal-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700'
    >
      <span className='grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal-800 text-white'>
        <Navigation size={19} aria-hidden />
      </span>
      <span className='min-w-0 flex-1' aria-live='polite' aria-atomic='true'>
        <strong className='block text-base'>
          Your contractor is on the way
        </strong>
        <span className='block truncate text-sm'>{trip.title}</span>
        {trip.eta && <ArrivalEstimate key={trip.eta.expiresAt} {...trip.eta} />}
      </span>
      <span className='flex shrink-0 items-center gap-1 text-sm font-semibold text-teal-800'>
        View job <ArrowRight size={16} aria-hidden />
      </span>
    </Link>
  );
}

// A location fix can expire between polls, even when the network is down.
function ArrivalEstimate({
  minutes,
  expiresAt,
}: {
  minutes: number;
  expiresAt: number;
}) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, expiresAt - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  if (expired) return null;
  return (
    <span className='mt-1 block text-sm font-semibold text-teal-800'>
      About {minutes} {minutes === 1 ? 'minute' : 'minutes'} away
    </span>
  );
}
