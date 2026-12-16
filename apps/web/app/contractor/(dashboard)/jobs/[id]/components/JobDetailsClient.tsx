'use client';

import React, { useState, useEffect } from 'react';
import {
  formatJobBudget,
  requirementLines,
} from '@/lib/contractor/bid-details';
import { useRouter } from 'next/navigation';
import { ContractorPageWrapper } from '@/app/contractor/components/ContractorPageWrapper';
import toast from 'react-hot-toast';
import { JobViewTracker } from '@/app/jobs/[id]/components/JobViewTracker';
import { logger } from '@mintenance/shared';
import { getCsrfHeaders } from '@/lib/csrf-client';
import Image from 'next/image';
import {
  ArrowLeft,
  ArrowRight,
  MapPin,
  CalendarDays,
  Bookmark,
  CheckCircle2,
  ClipboardList,
  ImageOff,
} from 'lucide-react';
import { TradeCover } from '../../../discover/components/DiscoverJobCard';
interface Job {
  id: string;
  title: string;
  description?: string;
  budget?: string | number | null;
  status: string;
  category?: string;
  created_at: string;
  homeowner_id: string;
  priority?: string;
  area?: string;
  canBid?: boolean;
  requirements?: unknown;
  photos?: string[];
}
interface Homeowner {
  id: string;
  first_name: string;
  last_name?: string;
  email?: string;
  profile_image_url?: string;
  created_at: string;
  phone?: string;
}

interface ExistingBid {
  bid_amount?: number;
  amount?: number;
  status: string;
}

interface JobDetailsClientProps {
  job: Job;
  homeowner: Homeowner;
  existingBid: ExistingBid | null;
}

export function JobDetailsClient({
  job,
  homeowner,
  existingBid,
}: JobDetailsClientProps) {
  const router = useRouter();
  const [selectedPhoto, setSelectedPhoto] = useState<number>(0);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [checking, setChecking] = useState(true);
  const [broken, setBroken] = useState<string[]>([]);
  // Cancel stale reads when navigating between jobs.
  useEffect(() => {
    const controller = new AbortController();
    setIsSaved(false);
    setChecking(true);
    async function checkIfSaved() {
      try {
        const response = await fetch('/api/contractor/saved-jobs', {
          signal: controller.signal,
        });
        if (response.ok) {
          const data = await response.json();
          if (!controller.signal.aborted)
            setIsSaved(data.jobIds?.includes(job.id) || false);
        }
      } catch (error) {
        if (!controller.signal.aborted)
          logger.error('Error checking saved status:', error, {
            service: 'ui',
          });
      }
    }
    void checkIfSaved().finally(() => {
      if (!controller.signal.aborted) setChecking(false);
    });
    return () => controller.abort();
  }, [job.id]);

  const handleSaveToggle = async () => {
    setIsSaving(true);
    try {
      if (isSaved) {
        // Unsave the job
        const response = await fetch(
          `/api/contractor/saved-jobs?jobId=${job.id}`,
          {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
              ...(await getCsrfHeaders()),
            },
          }
        );

        if (!response.ok) {
          throw new Error('Failed to unsave job');
        }

        setIsSaved(false);
        toast.success('Job removed from saved');
      } else {
        // Save the job
        const response = await fetch('/api/contractor/saved-jobs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(await getCsrfHeaders()),
          },
          body: JSON.stringify({ jobId: job.id }),
        });

        if (!response.ok) {
          const error = await response.json();
          // If already saved, still mark as saved locally
          if (response.status === 409) {
            setIsSaved(true);
            return;
          }
          throw new Error(error.error || 'Failed to save job');
        }

        setIsSaved(true);
        toast.success('Job saved! You can view it in your saved jobs.');
      }
    } catch (error) {
      logger.error('Error toggling save:', error, { service: 'ui' });
      toast.error(isSaved ? 'Failed to unsave job' : 'Failed to save job');
    } finally {
      setIsSaving(false);
    }
  };

  const instructions = requirementLines(job.requirements);
  const budget = formatJobBudget(job.budget);
  const canBid = job.canBid ?? job.status === 'posted';
  const editable =
    canBid &&
    (!existingBid || ['pending', 'withdrawn'].includes(existingBid.status));
  const photos = (job.photos ?? []).filter(
    (url) => url && !broken.includes(url)
  );
  const current = photos[selectedPhoto] ?? photos[0];
  const date = (value?: string) =>
    value && Number.isFinite(Date.parse(value))
      ? new Date(value).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'Europe/London',
        })
      : '';
  const posted = date(job.created_at);
  const joined = date(homeowner?.created_at);
  return (
    <ContractorPageWrapper>
      <JobViewTracker jobId={job.id} />
      <div className='mx-auto max-w-6xl space-y-3 pb-10 sm:space-y-5'>
        <button
          type='button'
          className='inline-flex min-h-11 items-center gap-2 font-semibold text-[#17614f]'
          onClick={() =>
            router.push(
              existingBid
                ? '/contractor/jobs?filter=bid'
                : '/contractor/discover'
            )
          }
        >
          <ArrowLeft size={18} />{' '}
          {existingBid ? 'Back to my bids' : 'Back to Discover'}
        </button>
        <section className='overflow-hidden rounded-2xl border border-[#d3e2d9] bg-white'>
          <TradeCover category={job.category} />
          <div className='space-y-3 p-4 sm:p-6'>
            <div className='flex flex-wrap items-center gap-2 text-sm'>
              <span className='rounded-full bg-[#e1f4ea] px-3 py-1 font-semibold text-[#125646]'>
                {canBid ? 'Open for bids' : 'Bidding closed'}
              </span>
              {['emergency', 'urgent', 'high'].includes(job.priority ?? '') && (
                <span className='font-semibold text-red-800'>Urgent</span>
              )}
              <span className='text-slate-600'>
                Job #{job.id.slice(0, 6).toUpperCase()}
              </span>
            </div>
            <h1 className='text-3xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-4xl'>
              {job.title}
            </h1>
            <div className='flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#40574e]'>
              <span className='inline-flex items-center gap-2'>
                <MapPin size={16} />
                {job.area
                  ? job.area + ' area · exact address after assignment'
                  : 'Address shared after assignment'}
              </span>
              {posted && (
                <span className='inline-flex items-center gap-2'>
                  <CalendarDays size={16} />
                  Posted {posted}
                </span>
              )}
            </div>
          </div>
        </section>
        <div className='grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,32%)]'>
          <aside className='space-y-3 rounded-2xl border border-[#cedfd7] bg-white p-4 sm:p-5 lg:sticky lg:top-5 lg:col-start-2 lg:row-start-1'>
            <h2 className='text-sm font-semibold text-[#426155]'>
              {existingBid
                ? 'Your bid'
                : budget === 'Not specified'
                  ? 'Open budget'
                  : 'Customer budget'}
            </h2>
            <p className='text-2xl font-bold tracking-tight'>
              {existingBid
                ? formatJobBudget(existingBid.bid_amount ?? existingBid.amount)
                : budget === 'Not specified'
                  ? 'Quote your own price'
                  : budget}
            </p>
            {existingBid && (
              <p className='capitalize'>
                {existingBid.status.replace(/_/g, ' ')}
              </p>
            )}
            {existingBid && (
              <button
                type='button'
                className='min-h-11 text-sm font-semibold underline'
                onClick={() =>
                  router.push('/contractor/bid/' + job.id + '?view=record')
                }
              >
                View bid record
              </button>
            )}
            {editable && (
              <button
                type='button'
                className='flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#16634f] px-4 font-semibold text-white hover:bg-[#124b3d]'
                onClick={() => router.push('/contractor/bid/' + job.id)}
              >
                {existingBid?.status === 'withdrawn'
                  ? 'Bid again'
                  : existingBid
                    ? 'Review your bid'
                    : 'Place bid'}{' '}
                <ArrowRight size={17} />
              </button>
            )}
            {!existingBid && canBid && (
              <button
                type='button'
                disabled={checking || isSaving}
                aria-pressed={isSaved}
                onClick={handleSaveToggle}
                className='flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#c9dbd2] font-semibold hover:bg-[#eef7f2] disabled:opacity-60'
              >
                <Bookmark size={17} fill={isSaved ? 'currentColor' : 'none'} />
                {isSaving ? 'Updating…' : isSaved ? 'Saved' : 'Save job'}
              </button>
            )}
            {editable && (
              <p className='text-sm leading-relaxed text-[#455d54]'>
                Include labour, materials and any travel in your price. Tell the
                homeowner when you can start.
              </p>
            )}
            <div className='flex items-center gap-3 border-t border-[#d9e6df] pt-4'>
              {homeowner?.profile_image_url ? (
                <Image
                  src={homeowner.profile_image_url}
                  alt=''
                  width={44}
                  height={44}
                  className='rounded-full'
                />
              ) : (
                <span className='grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#def1e5] font-bold'>
                  {homeowner?.first_name?.charAt(0) || 'H'}
                </span>
              )}
              <div className='min-w-0 break-words'>
                <p className='font-semibold'>
                  {homeowner?.first_name || 'Homeowner'}
                </p>
                <p className='text-sm text-slate-600'>
                  {joined ? 'Member since ' + joined : 'Homeowner'}
                </p>
              </div>
            </div>
          </aside>
          <div className='contents lg:block lg:min-w-0 lg:space-y-4 lg:col-start-1 lg:row-start-1'>
            <section className='order-first min-w-0 space-y-3 rounded-2xl border border-[#d3e2d9] bg-white p-4 sm:p-6'>
              <h2 className='flex items-center gap-2 text-xl font-bold'>
                <ClipboardList size={20} />
                Job brief
              </h2>
              <p className='whitespace-pre-line leading-relaxed [overflow-wrap:anywhere]'>
                {job.description || 'No further description provided.'}
              </p>
              {instructions.length > 0 && (
                <div className='space-y-3 rounded-xl bg-[#f0f7f3] p-4'>
                  <h3 className='font-semibold'>What to plan for</h3>
                  <ul className='space-y-3'>
                    {instructions.map((item, index) => (
                      <li
                        key={index}
                        className='flex gap-2 [overflow-wrap:anywhere]'
                      >
                        <CheckCircle2
                          size={18}
                          className='mt-1 shrink-0 text-[#17614f]'
                        />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!current && (
                <div className='flex items-center gap-2 text-sm text-slate-600'>
                  <ImageOff size={16} />
                  {broken.length
                    ? 'Job photos could not load.'
                    : 'No photos attached'}
                </div>
              )}
            </section>
            {current && (
              <section className='space-y-3 rounded-2xl border border-[#d3e2d9] bg-white p-5'>
                <h2 className='text-xl font-bold'>
                  Job photos · {photos.length}
                </h2>
                <div className='relative aspect-video overflow-hidden rounded-xl bg-slate-50'>
                  <Image
                    src={current}
                    alt={'Job photo ' + (photos.indexOf(current) + 1)}
                    fill
                    sizes='(max-width:768px) 100vw, 55vw'
                    className='object-contain'
                    onError={() => setBroken((prev) => [...prev, current])}
                  />
                </div>
                {photos.length > 1 && (
                  <div className='flex flex-wrap gap-2'>
                    {photos.map((photo, index) => (
                      <button
                        key={photo}
                        aria-label={'Show photo ' + (index + 1)}
                        aria-pressed={current === photo}
                        type='button'
                        onClick={() => setSelectedPhoto(index)}
                        className='relative h-16 w-20 overflow-hidden rounded-lg border-2 border-transparent aria-pressed:border-[#17614f]'
                      >
                        <Image
                          src={photo}
                          alt=''
                          fill
                          sizes='80px'
                          className='object-cover'
                        />
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </ContractorPageWrapper>
  );
}
