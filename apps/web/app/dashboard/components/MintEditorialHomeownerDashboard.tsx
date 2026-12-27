'use client';

import Link from 'next/link';
import { DashboardOnboarding } from '@/components/onboarding/OnboardingWrapper';
import {
  Plus,
  ChartNoAxesCombined,
  ClipboardList,
  MessagesSquare,
  ShieldCheck,
  CircleCheck,
  ArrowUpRight,
} from 'lucide-react';
import styles from './HomeownerDashboard.module.css';
import { ContractorJourneyBanner } from './ContractorJourneyBanner';
import { MintEditorialShell } from './mint-editorial/MintEditorialShell';
import { MintEditorialJobsPanel } from './mint-editorial/MintEditorialJobsPanel';
import { MintEditorialSidePanel } from './mint-editorial/MintEditorialSidePanel';
import {
  formatGBP,
  type DashboardData,
} from './mint-editorial/dashboardHelpers';

export function MintEditorialHomeownerDashboard({
  data,
}: {
  data: DashboardData;
}) {
  const {
    homeowner,
    metrics,
    activeJobs,
    pendingBids,
    upcomingAppointments,
    needsYou,
  } = data;
  // Distinct from totalSpent — see dashboardHelpers.ts. Without this
  // the PaymentProtected card never rendered (it gates on escrow > 0)
  // because the legacy `payments` table is empty in production.
  const escrowHeld = metrics.heldInEscrow;
  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const firstName = homeowner.name?.split(' ')[0] || 'there';
  const bidsWaiting = activeJobs.reduce(
    (count, job) =>
      count +
      (['posted', 'open', 'pending'].includes(job.status) ? job.bidsCount : 0),
    0
  );
  const topBid = pendingBids?.[0];
  const dispute = activeJobs.find((job) => job.status === 'disputed');
  const summary = [
    {
      label: 'Active jobs',
      value: metrics.activeJobs,
      Icon: ClipboardList,
      href: '/jobs',
      tone: 'green',
    },
    {
      label: 'Open bids',
      value: bidsWaiting,
      Icon: MessagesSquare,
      href: '/jobs?view=awaiting',
      tone: 'gold',
    },
    {
      label: 'Held for release',
      value: formatGBP(escrowHeld),
      Icon: ShieldCheck,
      href: '/payments',
      tone: 'blue',
    },
    {
      label: 'Completed',
      value: metrics.completedJobs,
      Icon: CircleCheck,
      href: '/jobs?view=done',
      tone: 'green',
    },
  ];

  return (
    <MintEditorialShell
      homeownerName={homeowner.name}
      email={homeowner.email}
      role={homeowner.role}
      postcode={homeowner.postcode}
      profileImageUrl={homeowner.avatar}
    >
      {/* Greeting */}
      <div className={styles.greeting}>
        <div className='col' style={{ gap: 6 }}>
          <div className='t-eyebrow'>{today}</div>
          <h1 className='t-h1'>Good day, {firstName}.</h1>
          <p className='t-body' style={{ maxWidth: 540 }}>
            {dispute
              ? 'A dispute is under review. You can follow its progress below.'
              : bidsWaiting
                ? `${bidsWaiting} ${bidsWaiting === 1 ? 'bid is' : 'bids are'} ready for review.`
                : activeJobs.length
                  ? 'Track your current work and upcoming visits.'
                  : 'Start a job or review your previous work.'}
          </p>
        </div>
        <div className='row' style={{ gap: 8 }}>
          <Link href='/financials' className='btn btn-secondary btn-sm'>
            <ChartNoAxesCombined size={16} /> Financials
          </Link>
          <Link href='/jobs/create' className='btn btn-primary'>
            <Plus size={14} strokeWidth={2} /> New job
          </Link>
        </div>
      </div>

      <ContractorJourneyBanner ownerId={homeowner.id} activeJobs={activeJobs} />
      <DashboardOnboarding />
      {/* KPI row */}
      <div className={styles.metrics}>
        {summary.map(({ label, value, Icon, href, tone }) => (
          <Link
            key={label}
            href={href}
            className={styles.metric}
            data-tone={tone}
          >
            <span className={styles.symbol}>
              <Icon size={19} />
            </span>
            <span>{label}</span>
            <ArrowUpRight size={15} aria-hidden />
            <strong>{value}</strong>
          </Link>
        ))}
      </div>

      {/* Two-column layout */}
      <div className={styles.content}>
        <MintEditorialJobsPanel activeJobs={activeJobs} />
        <MintEditorialSidePanel
          dispute={dispute}
          topBid={topBid}
          needsYou={needsYou}
          appointments={upcomingAppointments ?? []}
          escrowHeld={escrowHeld}
        />
      </div>
    </MintEditorialShell>
  );
}
