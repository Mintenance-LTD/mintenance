'use client';

import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  X,
  ChevronRight,
  Users,
  Wrench,
  Zap,
  Home,
  Paintbrush,
  Layers,
  Leaf,
  Sparkles,
  Hammer,
  Bot,
  MapPin,
} from 'lucide-react';
import { formatMilesFromKm } from '@mintenance/shared';
import { DiscoverPhotoCarousel } from './DiscoverPhotoCarousel';

// ── Match score SVG ring ──────────────────────────────────────────────────────
function MatchRing({ score }: { score: number }) {
  const r = 16;
  const circ = 2 * Math.PI * r;
  const fill = (score / 100) * circ;
  const color =
    score >= 80
      ? 'var(--me-ok-fg)'
      : score >= 60
        ? 'var(--me-warn-fg)'
        : 'var(--me-ink-4)';
  return (
    <div className='relative w-11 h-11 flex-shrink-0 flex items-center justify-center'>
      <svg
        className='absolute inset-0 -rotate-90'
        width={44}
        height={44}
        aria-hidden
      >
        <circle
          cx={22}
          cy={22}
          r={r}
          fill='none'
          stroke='var(--me-line-2)'
          strokeWidth={3}
        />
        <circle
          cx={22}
          cy={22}
          r={r}
          fill='none'
          stroke={color}
          strokeWidth={3}
          strokeDasharray={`${fill} ${circ - fill}`}
          strokeLinecap='round'
        />
      </svg>
      <span className='text-[11px] font-bold leading-none' style={{ color }}>
        {score}%
      </span>
    </div>
  );
}

// ── Types ─────────────────────────────────────────────────────────────────────
export interface AIAssessmentForCard {
  urgency?: string;
  confidence?: number;
  damage_type?: string;
  severity?: string;
  assessment_data?: {
    contractorAdvice?: {
      estimatedCost?: { min: number; max: number };
    };
  };
}

export interface DiscoverJob {
  id: string;
  title: string;
  description: string;
  category: string | null;
  budget: number;
  priority: string | null;
  photos: string[] | null;
  created_at: string;
  matchScore: number;
  distance?: number;
  bidCount?: number;
  latitude?: number | null;
  longitude?: number | null;
  property?: { address: string; postcode: string } | null;
  homeowner?: {
    first_name: string;
    last_name: string;
    rating: number | null;
  } | null;
  building_assessments?: AIAssessmentForCard[] | null;
}

interface DiscoverJobCardProps {
  job: DiscoverJob;
  isSaved: boolean;
  isLoading: boolean;
  onSaveToggle: (id: string, e?: React.MouseEvent) => void;
  onSkip: (id: string, e?: React.MouseEvent) => void;
  onNavigate: (id: string) => void;
  onHover?: (id: string | null) => void;
  onFocusPin?: (id: string) => void;
  pinFocused?: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
type IconComp = React.ComponentType<{ className?: string }>;

const CAT_ICONS: Record<string, IconComp> = {
  plumbing: Wrench,
  electrical: Zap,
  roofing: Home,
  painting: Paintbrush,
  flooring: Layers,
  gardening: Leaf,
  cleaning: Sparkles,
  carpentry: Hammer,
  general: Hammer,
};

/**
 * Standalone component that picks an icon by category. Doing the lookup
 * inside its own render (rather than `const CatIcon = getCatIcon(...)` in
 * the parent) keeps `DiscoverJobCard`'s render free of component-typed
 * locals — that pattern triggers `react-hooks/static-components` under
 * the React Compiler linter and breaks memoization under React 19.
 */
function CategoryIcon({
  category,
  className,
}: {
  category: string | null;
  className?: string;
}) {
  const Icon = CAT_ICONS[(category ?? 'general').toLowerCase()] ?? Hammer;
  return <Icon className={className} />;
}

/**
 * 2026-07-20 redesign: returns an eyebrow label + a value rather than one
 * flat string, so the money can be set as the card's visual anchor (a
 * contractor scanning a list decides on price first) with the qualifier
 * demoted to a small label above it.
 */
function getBudgetDisplay(job: DiscoverJob): {
  label: string | null;
  value: string;
} {
  // 2026-05-22: the homeowner-set "Up to £X" line was removed because it
  // anchored bids to the ceiling. The AI cost estimate (when present) is
  // still shown as a market reference, but no homeowner budget falls
  // through to the contractor any more.
  const est =
    job.building_assessments?.[0]?.assessment_data?.contractorAdvice
      ?.estimatedCost;
  if (est?.min != null && est?.max != null) {
    return {
      label: 'AI estimate',
      value: `£${est.min.toLocaleString()} – £${est.max.toLocaleString()}`,
    };
  }
  return { label: null, value: 'Quote your own price' };
}

/**
 * Returns true when the job was posted within the last 6 hours. Pure
 * function over the input — but `Date.now()` in render trips
 * `react-hooks/purity`. Callers compute this in a `useMemo` keyed on the
 * job id so SSR and the first client render agree, and the value only
 * recomputes when the card switches jobs.
 */
function isRecentJob(createdAt: string, nowMs: number): boolean {
  return nowMs - new Date(createdAt).getTime() < 6 * 60 * 60 * 1000;
}

// ── Component ─────────────────────────────────────────────────────────────────
export function DiscoverJobCard({
  job,
  isSaved,
  isLoading,
  onSaveToggle,
  onSkip,
  onNavigate,
  onHover,
  onFocusPin,
  pinFocused,
}: DiscoverJobCardProps) {
  const priority = (job.priority ?? 'low').toLowerCase();
  const [failedPhotos, setFailedPhotos] = useState<string[]>([]);
  const photos = (job.photos ?? []).filter(
    (url) => url && !failedPhotos.includes(url)
  );
  // Capture `Date.now()` inside an effect so it's read post-mount, not
  // during render. Render-time `Date.now()` (even inside useMemo) trips
  // `react-hooks/purity` because the factory still runs in render. On
  // SSR the badge is hidden; once the client mounts, `nowMs` populates
  // and the badge appears if recent. This also avoids any SSR/CSR
  // hydration mismatch on the time-sensitive "NEW" indicator.
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
  }, []);
  const isNew = React.useMemo(
    () => (nowMs == null ? false : isRecentJob(job.created_at, nowMs)),
    [job.created_at, nowMs]
  );
  // `job.distance` is km (as stored/queried); the UI speaks miles.
  const distBadge =
    job.distance != null ? formatMilesFromKm(job.distance) : undefined;
  const budgetStr = getBudgetDisplay(job);
  const hasBids = (job.bidCount ?? 0) > 0;
  const hasAI = (job.building_assessments?.length ?? 0) > 0;

  return (
    <div
      data-theme='mint-editorial'
      data-testid='job-card'
      data-job-id={job.id}
      className='flex flex-col min-w-0 rounded-2xl overflow-hidden cursor-pointer transition-shadow focus-within:ring-2 focus-within:ring-teal-700'
      style={{
        background: 'var(--me-surface)',
        border: '1px solid var(--me-line-2)',
        boxShadow: 'var(--me-shadow-card)',
        fontFamily: 'var(--me-font-body)',
        outline: pinFocused ? '2px solid var(--me-brand)' : undefined,
      }}
      onClick={() => onNavigate(job.id)}
      onMouseEnter={() => onHover?.(job.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      {/* Thumbnail */}
      {photos.length > 0 ? (
        <DiscoverPhotoCarousel
          key={photos.length}
          onPhotoError={(url) => setFailedPhotos((prev) => [...prev, url])}
          photos={photos}
          title={job.title}
          distanceBadge={distBadge}
          isNew={isNew}
        />
      ) : (
        <TradeCover
          category={job.category}
          distBadge={distBadge}
          isNew={isNew}
        />
      )}

      <div className='p-4 flex flex-1 flex-col'>
        {/* Title + match ring */}
        <div className='flex items-start gap-2 mb-1'>
          <div className='flex-1 min-w-0'>
            <h3
              className='text-xl font-bold tracking-tight line-clamp-2 break-words flex-1 min-w-0'
              style={{ color: 'var(--me-ink)' }}
            >
              {job.title}
            </h3>
            <div className='mb-2 mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--me-ink-2)]'>
              {photos.length > 0 && (
                <span className='inline-flex items-center gap-1 capitalize'>
                  <CategoryIcon category={job.category} className='h-4 w-4' />
                  {job.category?.replace(/_/g, ' ') || 'General'}
                </span>
              )}
              {Number.isFinite(Date.parse(job.created_at)) && (
                <time dateTime={job.created_at}>
                  Posted{' '}
                  {new Date(job.created_at).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'UTC',
                  })}
                </time>
              )}
              {['high', 'urgent', 'emergency'].includes(priority) && (
                <span className='font-semibold text-rose-800'>Urgent</span>
              )}
            </div>
          </div>
          <div className='flex flex-col items-center'>
            <MatchRing score={job.matchScore} />
            <span className='text-xs font-medium'>Match</span>
          </div>
        </div>
        <p
          className='text-sm leading-relaxed line-clamp-2 mb-3 break-words'
          style={{ color: 'var(--me-ink-2)' }}
        >
          {job.description}
        </p>

        {/* Budget (the card's anchor) + bid count */}
        <div className='flex items-end justify-between gap-2 mb-3'>
          <div className='min-w-0'>
            {budgetStr.label && (
              <div
                className='text-[10px] font-semibold uppercase tracking-wider'
                style={{ color: 'var(--me-ink-3)' }}
              >
                {budgetStr.label}
              </div>
            )}
            <div
              className='text-base font-bold tabular-nums'
              style={{ color: 'var(--me-brand-2)' }}
            >
              {budgetStr.value}
            </div>
          </div>
          {hasBids && (
            <span
              className='flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border'
              style={{
                color: 'var(--me-warn-fg)',
                background: 'var(--me-warn-bg)',
                borderColor: 'var(--me-warn-bg)',
              }}
            >
              <Users className='w-3 h-3' />
              {job.bidCount} bid{job.bidCount !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* AI badge */}
        {hasAI && (
          <span
            className='self-start inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border mb-3'
            style={{
              background: 'var(--me-info-bg)',
              color: 'var(--me-info-fg)',
              borderColor: 'var(--me-info-bg)',
            }}
          >
            <Bot className='w-3 h-3' /> AI Assessed
          </span>
        )}

        {/* Actions */}
        <div className='mt-auto flex flex-wrap gap-2 border-t border-[var(--me-line)] pt-3'>
          {onFocusPin && (
            <button
              type='button'
              aria-pressed={pinFocused}
              aria-label={`Show ${job.title} on map`}
              className='inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border'
              onClick={(event) => {
                event.stopPropagation();
                onFocusPin(job.id);
              }}
            >
              <MapPin className='w-4 h-4' aria-hidden='true' />
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(job.id);
            }}
            className='min-h-11 flex-1 flex items-center justify-center gap-1 px-2 py-2 text-sm font-semibold rounded-lg transition-colors'
            style={{
              background: 'var(--me-brand)',
              color: 'var(--me-on-brand)',
            }}
          >
            View &amp; bid <ChevronRight className='w-3 h-3' />
          </button>
          <button
            onClick={(e) => onSaveToggle(job.id, e)}
            disabled={isLoading}
            aria-pressed={isSaved}
            aria-label={isSaved ? 'Unsave job' : 'Save job'}
            className='inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border transition-colors'
            style={
              isSaved
                ? {
                    background: 'var(--me-brand-soft)',
                    borderColor: 'var(--me-brand-soft)',
                    color: 'var(--me-brand)',
                  }
                : {
                    background: 'var(--me-bg-2)',
                    borderColor: 'var(--me-line)',
                    color: 'var(--me-ink-3)',
                  }
            }
          >
            {isSaved ? (
              <BookmarkCheck className='w-4 h-4' />
            ) : (
              <Bookmark className='w-4 h-4' />
            )}
          </button>
          <button
            onClick={(e) => onSkip(job.id, e)}
            aria-label='Skip job'
            className='inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border transition-colors'
            style={{
              background: 'var(--me-bg-2)',
              borderColor: 'var(--me-line)',
              color: 'var(--me-ink-3)',
            }}
          >
            <X className='w-4 h-4' />
          </button>
        </div>
      </div>
    </div>
  );
}

export function TradeCover({
  category,
  distBadge,
  isNew,
}: {
  category?: string | null;
  distBadge?: string | null;
  isNew?: boolean;
}) {
  return (
    <div
      className='relative flex h-28 items-end gap-2 overflow-hidden p-5 text-white'
      style={{
        background:
          category?.toLowerCase() === 'plumbing'
            ? 'linear-gradient(105deg,#143947,#21687a)'
            : category?.toLowerCase() === 'painting'
              ? 'linear-gradient(105deg,#503849,#865a66)'
              : 'linear-gradient(105deg,#0c433b,#207d67)',
      }}
    >
      <svg
        viewBox='0 0 420 112'
        preserveAspectRatio='xMaxYMid slice'
        className='pointer-events-none absolute inset-0 h-full w-full'
        aria-hidden
      >
        <g stroke='#b6f5d2' strokeOpacity='.21' fill='none'>
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              transform={'translate(0,' + i * 9 + ')'}
              d='M-30 -25 Q90 50 211 -5 T450 -40'
            />
          ))}
        </g>
      </svg>
      <span className='absolute right-5 top-1/2 grid h-[72px] w-[72px] -translate-y-1/2 place-items-center rounded-full bg-[#D5F4DA]'>
        <CategoryIcon
          category={category ?? null}
          className='h-9 w-9 text-[#105849]'
        />
      </span>
      <span className='relative max-w-[65%] truncate text-lg font-semibold capitalize'>
        {category?.replace(/_/g, ' ') || 'General'}
      </span>
      {distBadge && (
        <span className='absolute top-4 left-5 bg-black/40 text-white text-xs font-medium px-2 py-0.5 rounded-full flex items-center gap-1'>
          <MapPin className='w-3 h-3' /> {distBadge}
        </span>
      )}
      {isNew && (
        <span
          className='absolute top-4 left-28 text-[10px] font-bold px-2 py-0.5 rounded-full'
          style={{
            background: 'var(--me-brand)',
            color: 'var(--me-on-brand)',
          }}
        >
          NEW
        </span>
      )}
    </div>
  );
}
