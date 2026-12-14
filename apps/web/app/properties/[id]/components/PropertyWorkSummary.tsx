'use client';
import {
  PROPERTY_JOB_STATUS_LABELS,
  isOpenPropertyJob,
} from '@mintenance/shared';
import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight, ArrowRight } from 'lucide-react';
import { JobThumbnail } from '@/components/jobs/JobThumbnail';
import { formatGBP } from '@/app/dashboard/components/mint-editorial/dashboardHelpers';
import styles from './PropertyWorkSummary.module.css';

interface WorkItem {
  id: string;
  title: string;
  status: string;
  category?: string;
  contractor?: string | null;
  date?: string;
  amount?: number;
}
export function PropertyWorkSummary({
  jobs,
  propertyId,
}: {
  jobs: WorkItem[];
  propertyId?: string;
}) {
  const [filter, setFilter] = useState('open');
  const [expanded, setExpanded] = useState(false);
  const open = jobs.filter((job) => isOpenPropertyJob(job.status));
  const visible = filter === 'all' ? jobs : open;

  return (
    <section className={styles.work} aria-labelledby='property-work-heading'>
      <header>
        <h2 id='property-work-heading'>Work at this property</h2>
        {propertyId && (
          <Link href={`/jobs?property_id=${encodeURIComponent(propertyId)}`}>
            Jobs page <ArrowRight size={15} />
          </Link>
        )}
      </header>
      <div
        className={styles.filters}
        role='group'
        aria-label='Filter property work'
      >
        {['open', 'all'].map((key) => (
          <button
            key={key}
            type='button'
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              setExpanded(false);
            }}
          >
            {key === 'all' ? 'All' : 'Open'} jobs (
            {key === 'all' ? jobs.length : open.length})
          </button>
        ))}
      </div>
      {!visible.length ? (
        <p className={styles.empty}>
          {filter === 'open'
            ? 'No open jobs recorded.'
            : 'No jobs recorded for this property.'}
        </p>
      ) : (
        <ul>
          {(expanded ? visible : visible.slice(0, 5)).map((job) => {
            const label =
              PROPERTY_JOB_STATUS_LABELS[job.status] ?? 'Status unavailable';
            const date = job.date && new Date(job.date);
            const meta = [
              job.contractor,
              date && Number.isFinite(date.getTime())
                ? 'Posted ' +
                  date.toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : null,
              job.amount && job.amount > 0
                ? `Budget ${formatGBP(job.amount)}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <li key={job.id}>
                <Link
                  href={`/jobs/${encodeURIComponent(job.id)}`}
                  className={styles.line}
                >
                  <JobThumbnail
                    title={job.title}
                    category={job.category}
                    small
                  />
                  <span>
                    <strong>{job.title}</strong>
                    {meta && <small>{meta}</small>}
                  </span>
                  <span className={styles.status} data-status={job.status}>
                    {label}
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {visible.length > 5 && (
        <button
          type='button'
          className={styles.more}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Show fewer jobs' : `Show all ${visible.length} jobs`}
        </button>
      )}
      <footer>
        Job history records maintenance activity. It doesn’t confirm the
        condition or safety of the property.
      </footer>
    </section>
  );
}
