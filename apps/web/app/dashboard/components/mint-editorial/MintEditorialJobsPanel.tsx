import Link from 'next/link';
import {
  ArrowRight,
  Plus,
  ShieldCheck,
  CalendarDays,
  ClipboardList,
} from 'lucide-react';
import { JobThumbnail } from '@/components/jobs/JobThumbnail';
import { formatGBP, type ActiveJob } from './dashboardHelpers';
import styles from '../HomeownerDashboard.module.css';

function nextStep(job: ActiveJob) {
  const status = job.status.toLowerCase();
  if (status === 'disputed')
    return ['Dispute under review', 'Review dispute', 'danger', 0] as const;
  if (['open', 'posted', 'pending'].includes(status)) {
    if (job.bidsCount > 0)
      return [
        `${job.bidsCount} new ${job.bidsCount === 1 ? 'bid' : 'bids'}`,
        'Compare bids',
        'ready',
        1,
      ] as const;
    return ['Awaiting bids', 'View details', 'waiting', 3] as const;
  }
  if (status === 'in_progress')
    return ['In progress', 'Track progress', 'ready', 2] as const;
  if (status === 'assigned')
    return [
      'Assigned',
      job.scheduledDate ? 'Review schedule' : 'Review upcoming work',
      'assigned',
      2,
    ] as const;
  if (status === 'completed')
    return ['Completed', 'Review completed work', 'ready', 4] as const;
  return [status.replace(/_/g, ' '), 'View details', 'other', 4] as const;
}

function ProjectRow({ job }: { job: ActiveJob }) {
  const [label, action, tone] = nextStep(job);
  const date = job.scheduledDate && new Date(job.scheduledDate);
  const held = job.escrowAmount ?? 0;
  const category = job.category
    ?.replace(/_/g, ' ')
    .replace(/^./, (l) => l.toUpperCase());
  return (
    <article className={styles.project}>
      <JobThumbnail
        title={job.title}
        category={job.category}
        photo={job.photoUrl}
      />
      <div className={styles.body}>
        <div className={styles.tags}>
          <span data-tone={tone}>{label}</span>
          {held > 0 && (
            <span data-tone='ready'>
              <ShieldCheck size={13} />
              {formatGBP(held)} held
            </span>
          )}
        </div>
        <h3 id={`project-${job.id}`}>{job.title}</h3>
        <div className={styles.meta}>
          <span>
            {job.contractor?.name || category || 'Awaiting contractor'}
          </span>
          {date &&
            Number.isFinite(date.getTime()) &&
            ['assigned', 'in_progress'].includes(job.status) && (
              <span>
                <CalendarDays size={14} /> Planned start{' '}
                {date.toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'Europe/London',
                })}
              </span>
            )}
        </div>
      </div>
      <Link
        className={styles.action}
        href={`/jobs/${job.id}`}
        aria-describedby={`project-${job.id}`}
      >
        {action}
        <ArrowRight size={16} aria-hidden />
      </Link>
    </article>
  );
}

export function MintEditorialJobsPanel({
  activeJobs,
}: {
  activeJobs: ActiveJob[];
}) {
  const ordered = [...activeJobs].sort(
    (a, b) => nextStep(a)[3] - nextStep(b)[3]
  );
  return (
    <section className={styles.jobs}>
      <header className={styles.head}>
        <h2>Active projects</h2>
        <Link href='/jobs'>
          All jobs <ArrowRight size={15} />
        </Link>
      </header>
      {ordered.length ? (
        ordered.slice(0, 6).map((job) => <ProjectRow key={job.id} job={job} />)
      ) : (
        <div className={styles.empty}>
          <ClipboardList size={30} />
          <h3>No active projects</h3>
          <p>Post a job to start receiving bids from local tradespeople.</p>
          <Link className='btn btn-primary' href='/jobs/create'>
            <Plus size={16} /> Post a job
          </Link>
        </div>
      )}
      {ordered.length > 6 && (
        <Link className={styles.more} href='/jobs'>
          Showing 6 of {ordered.length} active projects · View all jobs{' '}
          <ArrowRight size={15} />
        </Link>
      )}
    </section>
  );
}
