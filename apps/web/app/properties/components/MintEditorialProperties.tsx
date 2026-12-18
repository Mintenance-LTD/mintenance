'use client';
import { useState } from 'react';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  Plus,
  MapPin,
  ArrowRight,
  Building2,
  Star,
  Search,
  FolderOpen,
  ClipboardList,
} from 'lucide-react';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import { PendingPropertyInvites } from './PendingPropertyInvites';

interface PropertyStats {
  id: string;
  property_name: string | null;
  address: string | null;
  property_type?: string | null;
  is_primary?: boolean | null;
  is_favorited?: boolean;
  activeJobs: number;
  completedJobs: number;
  totalSpent: number;
  lastServiceDate: string | null;
  photos?: string[] | null;
}

interface Props {
  properties: PropertyStats[];
  propertyLimit: number | 'unlimited';
  sharedProperties?: ReactNode;
}

const formatGBP = (n: number) =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    maximumFractionDigits: 0,
  }).format(n);

const formatJobs = (active: number, done: number): string => {
  if (active === 0 && done === 0) return 'No active jobs';
  const parts: string[] = [];
  if (active > 0) parts.push(`${active} active`);
  if (done > 0) parts.push(`${done} done`);
  return parts.join(' · ');
};

function PropertyCard({ p }: { p: PropertyStats }) {
  const [broken, setBroken] = useState(false);
  const name = p.property_name || p.address || 'Untitled property';
  const url = '/properties/' + p.id;
  const photo = p.photos?.[0];
  return (
    <article
      className='card flex min-w-0 flex-col overflow-hidden'
      style={{ padding: 0 }}
    >
      <div className='flex flex-1 items-start gap-4 p-5'>
        {photo && !broken ? (
          <img
            loading='lazy'
            src={photo}
            onError={() => setBroken(true)}
            alt=''
            className='size-16 shrink-0 rounded-xl object-cover sm:size-20'
          />
        ) : (
          <span className='grid size-16 shrink-0 place-items-center rounded-xl bg-emerald-50 text-teal-800 sm:size-20'>
            <Building2 size={29} strokeWidth={1.6} />
          </span>
        )}
        <div className='min-w-0 [overflow-wrap:anywhere]'>
          {p.is_primary && (
            <span className='badge badge-brand mb-1'>
              <Star size={12} />
              Primary
            </span>
          )}
          <h3 className='t-h3'>
            <Link href={url} className='hover:underline'>
              {name}
            </Link>
          </h3>
          {p.address !== name && (
            <p className='t-meta mt-1 flex items-start gap-1'>
              <MapPin className='mt-0.5 shrink-0' size={14} />
              {p.address || 'No address'}
            </p>
          )}
        </div>
      </div>
      <dl className='mx-5 grid grid-cols-2 gap-3 border-y border-emerald-950/10 py-4'>
        <div>
          <dt className='t-meta'>Jobs</dt>
          <dd className='mt-1 font-semibold'>
            {formatJobs(p.activeJobs, p.completedJobs)}
          </dd>
        </div>
        <div>
          <dt className='t-meta'>Completed job budgets</dt>
          <dd className='mt-1 font-semibold'>
            {p.totalSpent > 0 ? formatGBP(p.totalSpent) : '—'}
          </dd>
        </div>
      </dl>
      <div className='flex flex-wrap items-center justify-between gap-2 p-4'>
        <Link
          className='btn btn-ghost btn-sm'
          aria-label={'Records for ' + name}
          href={url + '?tab=manage&manage=records'}
        >
          <FolderOpen size={16} />
          Records
        </Link>
        <Link
          href={url}
          className='btn btn-secondary btn-sm'
          aria-label={'Open ' + name}
        >
          Open <ArrowRight size={15} />
        </Link>
      </div>
    </article>
  );
}

export function MintEditorialProperties({
  properties,
  propertyLimit,
  sharedProperties,
}: Props) {
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(false);
  const query = search.trim().toLowerCase().replace(/\s+/g, '');
  const filtered = properties.filter(
    (p) =>
      (!active || p.activeJobs > 0) &&
      [p.property_name, p.address].some((value) =>
        (value ?? '').toLowerCase().replace(/\s+/g, '').includes(query)
      )
  );
  const atLimit =
    propertyLimit !== 'unlimited' && properties.length >= propertyLimit;
  const limitLabel =
    propertyLimit === 'unlimited'
      ? null
      : `${properties.length} of ${propertyLimit} properties`;

  return (
    <HomeownerPageWrapper>
      <div className='mb-6 flex flex-wrap items-center justify-between gap-4'>
        <div>
          <h1 className='t-h1'>Your properties</h1>
          <p className='t-body mt-1'>
            Manage jobs, inspections and documents by address.
          </p>
        </div>
        <div className='flex flex-wrap items-center gap-3'>
          <PendingPropertyInvites compact />
          {limitLabel && <span className='t-meta'>{limitLabel}</span>}
          {atLimit ? (
            <Link
              href='/homeowner/subscription'
              className='btn btn-secondary btn-sm'
            >
              Property limit reached · View plan
            </Link>
          ) : (
            <Link href='/properties/add' className='btn btn-primary btn-sm'>
              <Plus size={16} />
              Add property
            </Link>
          )}
        </div>
      </div>
      {sharedProperties}

      {properties.length === 0 ? (
        <div
          className='card'
          style={{ padding: '56px 24px', textAlign: 'center' }}
        >
          <p className='t-body' style={{ marginBottom: 12 }}>
            No properties of your own yet. Add one so every job and maintenance
            record stays tied to the right address.
          </p>
          {!atLimit && (
            <Link href='/properties/add' className='btn btn-primary'>
              <Plus size={14} strokeWidth={2} /> Add your first property
            </Link>
          )}
        </div>
      ) : (
        <section aria-label='Owned properties'>
          <div className='mb-4 flex flex-wrap items-center justify-between gap-3'>
            <h2 className='t-h2'>
              Owned by you{' '}
              <span className='t-meta' aria-live='polite'>
                ({filtered.length} of {properties.length})
              </span>
            </h2>
            <div className='flex min-w-0 flex-wrap items-center gap-2'>
              <label className='flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-emerald-900/20 bg-white px-3 focus-within:ring-2 focus-within:ring-teal-700'>
                <Search size={17} aria-hidden />
                <input
                  type='search'
                  className='min-w-0 w-full bg-transparent text-sm outline-none'
                  placeholder='Find a name or address'
                  aria-label='Search owned properties'
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <button
                type='button'
                aria-pressed={active}
                onClick={() => setActive(!active)}
                className={
                  'btn btn-sm ' + (active ? 'btn-primary' : 'btn-secondary')
                }
              >
                <ClipboardList size={15} />
                Active jobs
              </button>
            </div>
          </div>
          {filtered.length ? (
            <div
              className='grid gap-4'
              style={{
                gridTemplateColumns:
                  'repeat(auto-fill,minmax(min(100%,360px),1fr))',
              }}
            >
              {filtered.map((p) => (
                <PropertyCard key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <div className='card p-6 text-center'>
              <p className='mb-3'>No properties match these filters.</p>
              <button
                className='btn btn-secondary'
                type='button'
                onClick={() => {
                  setSearch('');
                  setActive(false);
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </section>
      )}
    </HomeownerPageWrapper>
  );
}
