'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ContractorPageWrapper } from '@/app/contractor/components/ContractorPageWrapper';
import { DiscoverMap } from './DiscoverMap';
import { LocationPromptModal } from './LocationPromptModal';
import toast from 'react-hot-toast';
import {
  MapPin,
  LayoutGrid,
  Map,
  Search,
  Bookmark,
  Undo2,
  SlidersHorizontal,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { milesToKm } from '@mintenance/shared';
import { DISCOVER_RADII_MILES } from '../discover-radius';

import { resolveJobCoordsAndDistance } from './discoverUtils';
import { useDiscoverJobActions } from './useDiscoverJobActions';
import { DiscoverJobCard, type DiscoverJob } from './DiscoverJobCard';
import { DiscoverFilters } from './DiscoverFilters';
import { DiscoverSkeletonCard } from './DiscoverSkeletonCard';
import { DiscoverJobsEmptyState } from './DiscoverJobsEmptyState';
import type { CoverageAreaForMap } from './DiscoverMapMarkers';

// ── Types ─────────────────────────────────────────────────────────────────────
interface ContractorLocation {
  latitude?: number | null;
  longitude?: number | null;
  city?: string | null;
  address?: string | null;
  postcode?: string | null;
}

interface ContractorDiscoverClientProps {
  jobs: DiscoverJob[];
  nearestFirst?: boolean;
  contractorId: string;
  contractorLocation?: ContractorLocation | null;
  radiusSearchAvailable: boolean;
  /** Active service areas (primary first) — coverage overlay +
   * viewport fallback when no stored location exists. 2026-07-17. */
  coverageAreas?: CoverageAreaForMap[];
}

type JobWithCoords = DiscoverJob & { lat?: number; lng?: number };

// ── Component ─────────────────────────────────────────────────────────────────
export function ContractorDiscoverClient({
  jobs,
  nearestFirst = false,
  contractorId,
  contractorLocation: initialLocation,
  radiusSearchAvailable,
  coverageAreas = [],
}: ContractorDiscoverClientProps) {
  const router = useRouter();

  // Core state
  const {
    savedJobIds,
    skippedJobIds,
    actionLoadingId,
    loadingSavedJobs,
    handleSaveToggle,
    handleSkip,
    resetReviewed,
  } = useDiscoverJobActions();
  const [showLocationPrompt, setShowLocationPrompt] = useState(false);
  const [contractorLocation, setContractorLocation] = useState(initialLocation);

  // Filter state
  // Default radius in MILES. Was 10km (~6mi); 10 mi aligns Discover with the
  // vocabulary Service Areas already uses (Standard 6 mi / Extended 10 mi) and
  // widens the default net slightly, which is contractor-friendly.
  const [selectedRadius, setSelectedRadius] = useState(10);
  const nextRadius = DISCOVER_RADII_MILES.find(
    (radius) => radius > selectedRadius
  );
  const expandRadius =
    radiusSearchAvailable && nextRadius != null
      ? () => setSelectedRadius(nextRadius)
      : undefined;
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [minBudget, setMinBudget] = useState(0);
  const [aiAssessedOnly, setAiAssessedOnly] = useState(false);

  const [query, setQuery] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);
  const search = query.trim().toLowerCase();
  const filtered = Boolean(
    selectedCategory || minBudget || aiAssessedOnly || search || savedOnly
  );
  const clear = () => {
    setQuery('');
    setSelectedCategory(null);
    setMinBudget(0);
    setAiAssessedOnly(false);
    setSavedOnly(false);
  };
  // UI state
  const renderEmptyState = () => (
    <DiscoverJobsEmptyState
      hasLocation={hasLocation}
      radiusSearchAvailable={radiusSearchAvailable}
      onExpandRadius={expandRadius}
      onLocation={() => setShowLocationPrompt(true)}
      onRetry={() => router.refresh()}
      onClear={filtered ? clear : undefined}
    />
  );
  const [viewMode, setViewMode] = useState<'split' | 'cards'>('split');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = [
    selectedCategory,
    minBudget > 0,
    aiAssessedOnly,
    selectedRadius !== 10,
  ].filter(Boolean).length;
  useEffect(() => {
    if (window.matchMedia?.('(max-width: 767px)').matches) setViewMode('cards');
  }, []);
  const [hoveredJobId, setHoveredJobId] = useState<string | null>(null);
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);

  const mapPanelRef = useRef<HTMLDivElement>(null);
  // Location prompt
  const hasLocation =
    contractorLocation?.latitude != null &&
    contractorLocation?.longitude != null;
  useEffect(() => {
    if (
      !hasLocation &&
      localStorage.getItem('location-prompt-dismissed') !== 'true'
    ) {
      const t = setTimeout(() => setShowLocationPrompt(true), 1000);
      return () => clearTimeout(t);
    }
  }, [hasLocation]);

  // Available jobs (skip filter)
  const availableJobs = useMemo(
    () => jobs.filter((j) => !skippedJobIds.has(j.id)),
    [jobs, skippedJobIds]
  );

  // Resolve coords + distance (PostGIS serverDistanceKm preferred —
  // see resolveJobCoordsAndDistance in discoverUtils).
  const jobsWithCoords = useMemo(
    () =>
      availableJobs.map((job) => {
        const j = job as DiscoverJob & {
          latitude?: number;
          longitude?: number;
          serverDistanceKm?: number | null;
        };
        return {
          ...job,
          ...resolveJobCoordsAndDistance(j, contractorLocation),
        } as JobWithCoords & { distance?: number };
      }),
    [availableJobs, contractorLocation]
  );

  // Apply all filters
  const filteredJobs = useMemo(() => {
    const matches = jobsWithCoords
      // `selectedRadius` is in MILES (the chips are authored in miles);
      // `j.distance` is in km, as stored and queried. Convert at the
      // comparison rather than converting every job's distance.
      .filter(
        (j) =>
          !radiusSearchAvailable ||
          (j.distance != null && j.distance <= milesToKm(selectedRadius))
      )
      .filter((j) => !selectedCategory || j.category === selectedCategory)
      .filter((j) => !minBudget || j.budget >= minBudget)
      .filter((j) => !savedOnly || savedJobIds.has(j.id))
      .filter(
        (j) =>
          !search ||
          [j.title, j.category, j.description].some((x) =>
            x?.toLowerCase().includes(search)
          )
      )
      .filter(
        (j) => !aiAssessedOnly || (j.building_assessments?.length ?? 0) > 0
      );
    if (nearestFirst && radiusSearchAvailable) {
      matches.sort(
        (a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity)
      );
    }
    return matches;
  }, [
    nearestFirst,
    search,
    savedOnly,
    savedJobIds,
    jobsWithCoords,
    selectedRadius,
    selectedCategory,
    minBudget,
    aiAssessedOnly,
    radiusSearchAvailable,
  ]);

  const pinJobId = hoveredJobId ?? focusedJobId;
  // Derived values
  const searchCentre = [contractorLocation?.city, contractorLocation?.postcode]
    .filter(Boolean)
    .join(' · ');
  const categories = useMemo(
    () => [...new Set(jobs.map((j) => j.category).filter(Boolean))] as string[],
    [jobs]
  );
  const hasPins = filteredJobs.some((j) => j.lat != null && j.lng != null);
  const split = viewMode === 'split' && hasPins;
  const savedCount = jobs.filter((j) => savedJobIds.has(j.id)).length;

  const cardProps = (job: JobWithCoords) => {
    const { lat, lng } = job;
    return {
      job,
      isSaved: savedJobIds.has(job.id),
      isLoading: actionLoadingId === job.id,
      onSaveToggle: handleSaveToggle,
      onSkip: handleSkip,
      onNavigate: (id: string) => router.push(`/contractor/bid/${id}/details`),
      onHover: setHoveredJobId,
      onFocusPin:
        split && lat != null && lng != null
          ? () => {
              setFocusedJobId(job.id);

              if (window.innerWidth < 1024)
                mapPanelRef.current?.scrollIntoView({ block: 'nearest' });
            }
          : undefined,
      pinFocused: job.id === pinJobId,
    };
  };

  return (
    <ContractorPageWrapper>
      <div className='relative mb-4 flex flex-wrap items-start justify-between gap-3'>
        <div>
          <h1 className='text-2xl sm:text-3xl font-bold tracking-tight'>
            Discover jobs
          </h1>
          <p className='mt-3 sm:mt-1 flex items-center gap-1.5 text-sm text-[var(--me-ink-2)]'>
            <MapPin aria-hidden size={16} className='text-[var(--me-brand)]' />
            {hasLocation
              ? 'Search centre · ' + (searchCentre || 'Saved location')
              : 'Choose a search centre to see distances.'}
            <button
              type='button'
              className='px-1 py-1 font-semibold text-[var(--me-brand)] underline underline-offset-4'
              onClick={() => setShowLocationPrompt(true)}
            >
              {hasLocation ? 'Edit' : 'Set location'}
            </button>
          </p>
        </div>
        <button
          aria-pressed={savedOnly}
          type='button'
          onClick={() => setSavedOnly((v) => !v)}
          className='absolute right-0 -top-1 sm:static inline-flex min-h-10 items-center gap-1.5 rounded-xl border bg-white px-3 text-sm font-semibold aria-pressed:bg-[var(--me-brand)] aria-pressed:text-white'
        >
          <Bookmark size={17} fill={savedOnly ? 'currentColor' : 'none'} />
          <span className='sr-only sm:not-sr-only'>Saved jobs</span> (
          {savedCount})
        </button>
      </div>
      <section
        aria-label='Filter jobs'
        className='mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--me-line)] bg-white p-3 shadow-sm'
      >
        <label className='flex min-h-12 min-w-0 md:min-w-[min(100%,210px)] flex-1 items-center gap-2 rounded-xl border px-3'>
          <Search size={18} className='shrink-0 text-[var(--me-brand)]' />
          <input
            aria-label='Search jobs'
            type='search'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Search jobs or trades'
            className='min-w-0 flex-1 bg-transparent py-2 text-sm'
          />
        </label>
        <button
          type='button'
          aria-label='Job filters'
          aria-expanded={filtersOpen}
          aria-controls='discover-controls'
          onClick={() => setFiltersOpen((v) => !v)}
          className='inline-flex h-12 items-center justify-center gap-1 rounded-xl bg-[var(--me-bg-2)] px-3 font-semibold md:hidden'
        >
          <SlidersHorizontal size={19} />
          {filterCount || null}
        </button>
        <div
          id='discover-controls'
          className={
            (filtersOpen ? 'block' : 'hidden') +
            ' w-full md:block md:w-auto md:max-w-full'
          }
        >
          <DiscoverFilters
            categories={categories}
            selectedCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            selectedRadius={selectedRadius}
            onRadiusChange={setSelectedRadius}
            minBudget={minBudget}
            onMinBudgetChange={setMinBudget}
            aiAssessedOnly={aiAssessedOnly}
            onAiAssessedToggle={() => setAiAssessedOnly((v) => !v)}
            hasLocation={radiusSearchAvailable}
          />
        </div>
      </section>
      <div className='mb-4 flex flex-wrap items-center gap-3 text-sm'>
        <h2
          className='mr-auto w-full sm:w-auto text-xl font-bold tracking-tight'
          data-discovery-mode={
            loadingSavedJobs ? 'loading' : split ? 'map' : 'cards'
          }
          aria-live='polite'
        >
          {loadingSavedJobs
            ? 'Finding jobs…'
            : filteredJobs.length +
              (savedOnly ? ' saved' : '') +
              (filteredJobs.length === 1 ? ' job' : ' jobs')}{' '}
          {radiusSearchAvailable && !loadingSavedJobs && (
            <span className='text-sm font-normal tracking-normal text-[var(--me-ink-2)]'>
              within {selectedRadius} mi
            </span>
          )}
        </h2>
        {skippedJobIds.size > 0 && (
          <button
            type='button'
            className='flex items-center gap-2 py-2 font-medium underline'
            onClick={resetReviewed}
          >
            <Undo2 size={15} />
            Restore skipped ({skippedJobIds.size})
          </button>
        )}
        {filtered && filteredJobs.length > 0 && (
          <button
            className='py-2 font-semibold underline'
            type='button'
            onClick={clear}
          >
            Clear filters
          </button>
        )}
        {radiusSearchAvailable ? (
          <label className='flex items-center gap-2 font-medium'>
            <span className='sr-only sm:not-sr-only'>Sort by</span>
            <select
              className='min-h-11 rounded-lg border border-slate-300 bg-white px-1 sm:px-3 text-slate-900'
              value={nearestFirst ? 'distance' : 'match'}
              onChange={(event) => {
                const url = new URL(window.location.href);
                if (event.target.value === 'distance')
                  url.searchParams.set('sort', 'distance');
                else url.searchParams.delete('sort');
                router.replace(url.pathname + url.search, { scroll: false });
              }}
            >
              <option value='match'>Best match</option>
              <option value='distance'>Nearest first</option>
            </select>
          </label>
        ) : (
          hasLocation && (
            <p role='status'>
              Distance search is unavailable. Showing jobs by match instead.
            </p>
          )
        )}

        <div
          role='group'
          aria-label='Job view'
          className='ml-auto sm:ml-0 flex rounded-xl bg-[var(--me-bg-2)] p-1'
        >
          {(['split', 'cards'] as const).map((mode) => (
            <button
              type='button'
              key={mode}
              aria-pressed={viewMode === mode}
              onClick={() => setViewMode(mode)}
              className='inline-flex min-h-10 items-center gap-1 rounded-lg px-2 sm:px-3 font-semibold aria-pressed:bg-white aria-pressed:shadow-sm'
            >
              {mode === 'split' ? (
                <>
                  <Map size={16} />
                  Map
                </>
              ) : (
                <>
                  <LayoutGrid size={16} />
                  Cards
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      {loadingSavedJobs ? (
        <div className='grid gap-4 sm:grid-cols-2'>
          {[1, 2].map((i) => (
            <DiscoverSkeletonCard key={i} />
          ))}
        </div>
      ) : filteredJobs.length === 0 ? (
        renderEmptyState()
      ) : (
        <>
          {viewMode === 'split' && !hasPins && (
            <p role='status' className='mb-4 text-sm'>
              No map locations for these jobs. You can still browse the cards.
            </p>
          )}
          <div
            className={
              split
                ? 'flex flex-col-reverse items-start gap-5 lg:grid lg:grid-cols-[minmax(340px,2fr)_3fr]'
                : 'grid gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))]'
            }
          >
            {split ? (
              <>
                <div className='grid w-full min-w-0 gap-4'>
                  {filteredJobs.map((job) => (
                    <DiscoverJobCard key={job.id} {...cardProps(job)} />
                  ))}
                </div>
                <div
                  ref={mapPanelRef}
                  className='w-full min-w-0 lg:sticky lg:top-6'
                >
                  <DiscoverMap
                    jobs={filteredJobs}
                    location={contractorLocation}
                    areas={coverageAreas}
                    highlight={pinJobId}
                    onCards={() => setViewMode('cards')}
                  />
                </div>
              </>
            ) : (
              filteredJobs.map((job) => (
                <DiscoverJobCard key={job.id} {...cardProps(job)} />
              ))
            )}
          </div>
        </>
      )}
      <LocationPromptModal
        isOpen={showLocationPrompt}
        onClose={() => setShowLocationPrompt(false)}
        onLocationSet={(loc) => {
          setContractorLocation(loc);
          toast.success('Location saved!');
          router.refresh();
        }}
        contractorId={contractorId}
      />
    </ContractorPageWrapper>
  );
}
