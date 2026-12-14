'use client';

import Link from 'next/link';
import {
  BedDouble,
  Bath,
  CalendarDays,
  House,
  Maximize2,
  FolderOpen,
  CheckCircle2,
  Clock,
  Edit3,
  MapPin,
  Plus,
  PoundSterling,
} from 'lucide-react';
import { PropertyWorkSummary } from './PropertyWorkSummary';

export interface PropertyShape {
  id: string;
  name: string;
  address: string;
  city?: string;
  postcode?: string;
  type: string;
  bedrooms: number;
  bathrooms: number;
  portfolioLinked?: boolean;
  squareFeet: number;
  yearBuilt: number;
  images: string[];
  // Access & contacts (migration 20260520000003). Nullable on
  // every install — the picker on the Access tab initialises empty
  // when these are unset.
  access_mode?: 'key_safe' | 'smart_lock' | 'in_person' | null;
  key_safe_code?: string | null;
  entry_secret_unavailable?: boolean;
  access_notes?: string | null;
  stopcock_location?: string | null;
  gas_isolator_location?: string | null;
  consumer_unit_location?: string | null;
}

export interface JobItem {
  archived?: boolean;
  id: string;
  title: string;
  status: string;
  contractor: string | null;
  contractorId?: string | null;
  amount: number;
  date: string;
  category: string;
}

export interface Stats {
  completedJobs: number;
  activeJobs: number;
  totalSpent: number;
}

export const formatGBP = (n: number) =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);

export function fullAddress(p: PropertyShape): string {
  const parts: string[] = [];
  for (const part of [p.address, p.city, p.postcode]) {
    const value = part?.trim();
    if (!value) continue;
    const normalize = (text: string) =>
      text.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (
      !parts.some((existing) => normalize(existing).includes(normalize(value)))
    )
      parts.push(value);
  }
  return parts.join(', ');
}

function StatTile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div
      style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}
    >
      <span
        style={{
          width: 36,
          height: 36,
          borderRadius: 8,
          background: 'var(--me-brand-soft)',
          color: 'var(--me-brand)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
      <div className='col' style={{ gap: 0 }}>
        <div className='t-meta'>{label}</div>
        <div className='me-list-amount' style={{ fontSize: 20 }}>
          {value}
        </div>
      </div>
    </div>
  );
}

// PhotoHero lives in its own file so this module stays under the
// 500-line MDC cap. Re-export here so callers can keep importing
// from MintEditorialPropertyCards.
export { PhotoHero } from './MintEditorialPropertyPhotoHero';

export function PropertyHeader({
  property,
  stats,
}: {
  property: PropertyShape;
  stats: Stats;
}) {
  return (
    <div className='pw-summary'>
      <div className='between' style={{ marginBottom: 16, gap: 16 }}>
        <div className='col' style={{ gap: 4, minWidth: 0 }}>
          <h1 className='t-h1'>{property.name}</h1>
          <div
            className='t-meta'
            style={{ display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <MapPin size={12} strokeWidth={1.75} />
            {fullAddress(property) || 'No address set'}
          </div>
        </div>
        <div className='row' style={{ gap: 8 }}>
          <Link
            href={`/properties/${property.id}/edit`}
            className='btn btn-secondary btn-sm'
            aria-label='Edit property'
          >
            <Edit3 size={15} strokeWidth={1.75} /> Edit
          </Link>
        </div>
      </div>
      <div
        className='me-prop-stats'
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 16,
          paddingTop: 12,
          borderTop: '1px solid var(--me-line-2)',
          alignItems: 'center',
        }}
      >
        <StatTile
          icon={<CheckCircle2 size={16} strokeWidth={1.75} />}
          label='Completed jobs'
          value={String(stats.completedJobs)}
        />
        <StatTile
          icon={<Clock size={16} strokeWidth={1.75} />}
          label='Open jobs'
          value={String(stats.activeJobs)}
        />
        <StatTile
          icon={<PoundSterling size={16} strokeWidth={1.75} />}
          label='Completed job budgets'
          value={stats.totalSpent > 0 ? formatGBP(stats.totalSpent) : '—'}
        />
      </div>
      <div className='pw-property-actions'>
        <Link
          className='btn btn-primary'
          href={`/jobs/create?property_id=${property.id}`}
        >
          <Plus size={16} />
          Post a job
        </Link>
        <Link
          className='btn btn-secondary'
          href={`/properties/${property.id}?tab=manage&manage=records`}
        >
          <FolderOpen size={16} />
          Property records
        </Link>
      </div>
    </div>
  );
}

export function PropertyDetailsCard({ property }: { property: PropertyShape }) {
  const items: { label: string; value: string }[] = [
    {
      label: 'Type',
      value:
        property.type
          ?.replace(/_/g, ' ')
          .replace(/^./, (c) => c.toUpperCase()) || '—',
    },
    {
      label: 'Year built',
      value: property.yearBuilt > 0 ? String(property.yearBuilt) : '—',
    },
    {
      label: 'Bedrooms',
      value: property.bedrooms > 0 ? String(property.bedrooms) : '—',
    },
    {
      label: 'Bathrooms',
      value: property.bathrooms > 0 ? String(property.bathrooms) : '—',
    },
  ];
  if (property.squareFeet > 0) {
    items.push({
      label: 'Floor area',
      value: `${property.squareFeet.toLocaleString('en-GB')} sq ft`,
    });
  }
  const icons = [House, CalendarDays, BedDouble, Bath, Maximize2];
  return (
    <section className='pw-card pw-facts'>
      <h2>Property details</h2>
      <dl>
        {items.map(({ label, value }, index) => {
          const Icon = icons[index];
          return (
            <div key={label}>
              <dt>
                <Icon size={17} aria-hidden />
                {label}
              </dt>
              <dd>{value}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

export function PropertyHealthCard({
  property,
  jobs,
}: {
  property: PropertyShape;
  jobs: JobItem[];
  stats: Stats;
}) {
  return <PropertyWorkSummary jobs={jobs} propertyId={property.id} />;
}
