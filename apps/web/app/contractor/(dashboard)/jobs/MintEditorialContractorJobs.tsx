'use client';

/* eslint-disable @next/next/no-img-element */

import { TradeCover } from '../discover/components/DiscoverJobCard';
import { cleanAddress } from '@/lib/utils/location';
import React from 'react';
import Link from 'next/link';
import { MapPin, Search, Plus, X } from 'lucide-react';
import { formatMoney } from '@/lib/utils/currency';
import { MintEditorialEmptyState } from '@/components/mint-editorial/MintEditorialEmptyState';
import type { Job, JobsFilter, JobStats } from './types';
import { ContractorJobCardContext } from './components/ContractorJobCardContext';
import { disputeHref } from '@/lib/disputes/presentation';

interface Props {
  filter: JobsFilter;
  setFilter: (f: JobsFilter) => void;
  categoryFilter: string;
  setCategoryFilter: (c: string) => void;
  stats: JobStats;
  loadingStats: boolean;
  jobs: Job[];
  loadingJobs: boolean;
  jobsUnavailable?: boolean;
  statsUnavailable?: boolean;
  retry?: () => void;
}

const FILTERS: { key: JobsFilter; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'bid', label: 'My bids' },
  { key: 'viewed', label: 'Viewed' },
  { key: 'saved', label: 'Saved' },
  { key: 'completed', label: 'Completed' },
];

const CATEGORIES = [
  { value: 'all', label: 'All trades' },
  { value: 'plumbing', label: 'Plumbing' },
  { value: 'electrical', label: 'Electrical' },
  { value: 'heating', label: 'Heating' },
  { value: 'carpentry', label: 'Carpentry' },
  { value: 'painting', label: 'Painting' },
  { value: 'roofing', label: 'Roofing' },
  { value: 'flooring', label: 'Flooring' },
  { value: 'gardening', label: 'Gardening' },
  { value: 'cleaning', label: 'Cleaning' },
  { value: 'handyman', label: 'Handyman' },
] as const;

function statusBadge(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'assigned')
    return <span className='badge badge-info'>Assigned</span>;
  if (s === 'in_progress')
    return <span className='badge badge-info'>In progress</span>;
  if (s === 'completed')
    return <span className='badge badge-ok'>Completed</span>;
  if (s === 'posted' || s === 'open')
    return <span className='badge badge-warn'>Available</span>;
  if (s === 'cancelled' || s === 'disputed')
    return <span className='badge badge-err'>{status}</span>;
  return <span className='badge badge-mute'>{status}</span>;
}

function priorityChip(priority: string) {
  const p = (priority || '').toLowerCase();
  if (p === 'emergency' || p === 'urgent')
    return <span className='badge badge-err'>Urgent</span>;
  if (p === 'high') return <span className='badge badge-warn'>High</span>;
  return null;
}

function JobCard({ job }: { job: Job }) {
  const isAssigned =
    (!job.bid_status || job.bid_status === 'accepted') &&
    ['assigned', 'in_progress', 'completed', 'disputed'].includes(job.status);
  const [failedPhotos, setFailedPhotos] = React.useState<string[]>([]);
  const photos = (job.photos ?? []).filter(
    (url) =>
      url &&
      !failedPhotos.includes(url) &&
      !/(?:^|\/)(?:placeholder|default-property)[^/]*\.(?:png|svg|jpg|webp)(?:\?|$)/i.test(
        url
      )
  );
  const amount = job.total_amount ?? job.budget;
  return (
    <article
      className='card'
      style={{
        overflow: 'hidden',
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {photos.length ? (
        <div className='relative h-28'>
          <img
            src={photos[0]}
            alt=''
            className='h-full w-full object-cover'
            onError={() => setFailedPhotos((prev) => [...prev, photos[0]])}
          />
          {photos.length > 1 && (
            <span className='absolute bottom-2 right-2 rounded-lg bg-black/70 px-2 py-1 text-xs text-white'>
              {photos.length} photos
            </span>
          )}
        </div>
      ) : (
        <TradeCover category={job.category} />
      )}
      <div
        className='card-pad'
        style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        <div className='row' style={{ gap: 6, flexWrap: 'wrap' }}>
          {statusBadge(
            job.contractor_action?.kind === 'dispute' ? 'disputed' : job.status
          )}
          {priorityChip(job.priority)}
          {photos.length > 0 && job.category ? (
            <span className='badge badge-mute'>{job.category}</span>
          ) : null}
        </div>
        <h3 className='text-lg font-bold leading-tight [overflow-wrap:anywhere]'>
          <Link
            href={
              isAssigned
                ? '/contractor/jobs/' + job.id
                : '/contractor/bid/' + job.id + '/details'
            }
            className='hover:underline'
          >
            {job.title}
          </Link>
        </h3>
        {job.location ? (
          <div
            className='row'
            style={{ gap: 4, color: 'var(--me-ink-3)', fontSize: 14 }}
          >
            <MapPin size={16} strokeWidth={1.75} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {cleanAddress(job.location)}
            </span>
          </div>
        ) : null}
        <ContractorJobCardContext job={job} />
        <div
          className='between'
          style={{
            marginTop: 'auto',
            paddingTop: 14,
            borderTop: '1px solid var(--me-line)',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div className='col' style={{ gap: 0 }}>
            {job.bid_status && (
              <span className='t-meta'>Your bid: {job.bid_status}</span>
            )}
            {isAssigned && amount > 0 ? (
              <>
                <span className='t-meta' style={{ fontSize: 11 }}>
                  Job value
                </span>
                <span className='me-list-amount' style={{ fontSize: 20 }}>
                  {formatMoney(amount)}
                </span>
              </>
            ) : null}
          </div>
          {job.bid_status && job.bid_status !== 'accepted' ? (
            <Link
              href={`/contractor/bid/${job.id}/details`}
              className='btn btn-primary min-h-11'
            >
              View {job.bid_status} bid →
            </Link>
          ) : isAssigned ? (
            <Link
              href={
                job.contractor_action?.escrowId
                  ? disputeHref(job.contractor_action.escrowId)
                  : `/contractor/jobs/${job.id}${job.contractor_action?.kind === 'photos' ? '#before-photos' : ''}`
              }
              className='btn btn-primary min-h-11'
            >
              {job.contractor_action?.escrowId
                ? 'View dispute →'
                : job.contractor_action?.kind === 'photos'
                  ? 'Upload before photos →'
                  : job.status === 'completed'
                    ? 'View completed job →'
                    : job.status === 'assigned'
                      ? 'Open job →'
                      : 'Manage active job →'}
            </Link>
          ) : (
            <Link
              href={`/contractor/bid/${job.id}`}
              className='btn btn-primary min-h-11'
            >
              {job.bid_status ? 'View bid →' : 'View & bid →'}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

export function MintEditorialContractorJobs({
  filter,
  setFilter,
  categoryFilter,
  setCategoryFilter,
  stats,
  loadingStats,
  jobs,
  loadingJobs,
  jobsUnavailable,
  statsUnavailable,
  retry,
}: Props) {
  const [query, setQuery] = React.useState('');
  const q = query.trim().toLowerCase();
  const visible = jobs.filter(
    (job) =>
      !q ||
      [
        job.title,
        job.location,
        job.category,
        '#' + job.id.slice(0, 6),
        job.homeowner?.name,
      ].some((value) => value?.toLowerCase().includes(q))
  );
  const reset = () => {
    setQuery('');
    setCategoryFilter('all');
  };
  return (
    <>
      <div className='mb-5 flex flex-wrap items-center justify-between gap-3'>
        <h1 className='t-h1'>Your jobs</h1>
        <Link href='/contractor/discover' className='btn btn-primary'>
          <Plus size={17} />
          Find work
        </Link>
      </div>
      <div className='mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4'>
        {[
          ['Active', stats.active, 'Assigned or in progress'],
          ['Pending', stats.pending, 'Awaiting homeowner'],
          ['Completed', stats.completed, 'All time'],
          [
            'Total value',
            formatMoney(stats.totalValue),
            'Booked and completed',
          ],
        ].map(([label, num, hint]) => (
          <div
            className='card flex min-w-0 flex-wrap items-baseline justify-between gap-1 p-3 sm:flex-col sm:p-4'
            key={label}
          >
            <span className='text-sm font-semibold'>{label}</span>
            <strong className='text-xl sm:text-2xl tracking-tight tabular-nums [overflow-wrap:anywhere]'>
              {loadingStats || statsUnavailable ? '—' : num}
            </strong>
            <span className='t-meta hidden sm:block'>{hint}</span>
          </div>
        ))}
      </div>
      <div className='card mb-4 flex flex-wrap items-center gap-3 p-3'>
        <div
          role='group'
          aria-label='Job status'
          className='flex min-w-0 max-w-full flex-wrap gap-1'
        >
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type='button'
              aria-pressed={filter === f.key}
              className={
                'flex-auto rounded-xl px-3 py-3 text-sm font-semibold ' +
                (filter === f.key
                  ? 'bg-[#145946] text-white'
                  : 'hover:bg-[#edf5ef]')
              }
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <label className='flex min-h-11 min-w-0 flex-[1_1_8rem] sm:flex-[1_1_13rem] items-center gap-2 rounded-xl border border-[#c7d9cf] px-3'>
          <Search aria-hidden size={17} />
          <input
            type='search'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label='Search your jobs'
            placeholder='Search jobs'
            className='min-w-0 flex-1 bg-transparent text-base'
          />
        </label>
        <select
          className='min-h-11 max-w-full rounded-xl border border-[#c7d9cf] bg-white px-3 text-base'
          aria-label='Filter by trade'
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      {statsUnavailable && !jobsUnavailable && (
        <div
          role='alert'
          className='mb-4 flex flex-wrap items-center justify-between gap-2'
        >
          Job totals are unavailable.
          <button type='button' className='btn btn-secondary' onClick={retry}>
            Retry totals
          </button>
        </div>
      )}
      {!loadingJobs && !jobsUnavailable && (q || categoryFilter !== 'all') ? (
        <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
          <span role='status'>
            {visible.length} matching {visible.length === 1 ? 'job' : 'jobs'}
          </span>
          <button className='btn btn-ghost' onClick={reset}>
            <X size={16} />
            Clear filters
          </button>
        </div>
      ) : null}
      {/* List */}
      {loadingJobs ? (
        <div
          className='card card-pad'
          style={{ textAlign: 'center', padding: '40px 20px' }}
        >
          <p className='t-body'>Loading jobs…</p>
        </div>
      ) : jobsUnavailable ? (
        <div className='card p-6'>
          <h2 role='alert' className='t-h3'>
            We couldn’t load your jobs
          </h2>
          <p className='t-body'>Your filters are still in place.</p>
          <button
            type='button'
            className='btn btn-primary mt-4'
            onClick={retry}
          >
            Retry jobs
          </button>
        </div>
      ) : visible.length === 0 && (q || categoryFilter !== 'all') ? (
        <div className='card p-6'>
          <h2 className='t-h3'>No matching jobs</h2>
          <p className='t-body'>Try a different reference, area or trade.</p>
        </div>
      ) : jobs.length === 0 ? (
        <MintEditorialEmptyState
          icon={Search}
          title={
            filter === 'active'
              ? categoryFilter !== 'all'
                ? 'No active jobs match this filter'
                : 'No active jobs'
              : filter === 'bid'
                ? 'No bids submitted yet'
                : filter === 'completed'
                  ? 'Nothing completed yet'
                  : `No ${filter} jobs`
          }
          body={
            filter === 'active'
              ? categoryFilter !== 'all'
                ? 'Choose All trades or another trade to see your other active jobs.'
                : 'Browse Discover to find new work nearby.'
              : filter === 'bid'
                ? 'Jobs you bid on in Discover will appear here.'
                : filter === 'saved'
                  ? 'Save jobs in Discover to find them here.'
                  : filter === 'viewed'
                    ? 'Open a job in Discover to see it here.'
                    : 'Finished jobs will appear here after sign-off.'
          }
          cta={{
            label: 'Find work to bid on',
            href: '/contractor/discover',
          }}
        />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              'repeat(auto-fit, minmax(min(100%, 310px), 1fr))',
            gap: 16,
            maxWidth: visible.length === 1 ? 560 : undefined,
          }}
        >
          {visible.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      )}
    </>
  );
}
