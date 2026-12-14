'use client';

/**
 * Mint Editorial port of `/contractor/jobs/[id]` — the editorial
 * layout target requested in the 2026-05-12 user-feedback
 * screenshots.
 *
 * Layout (from the editorial mock):
 *   - Header: back link + job title (`.t-h1`) + meta row
 *     (status badge · location · escrow held · posted date)
 *   - Two-column body (lg+):
 *     - Left main:
 *       - Job progress pill segments (5-step horizontal)
 *       - Stage action card (primary CTA matching the lifecycle stage)
 *       - Customer brief card (description + photo grid)
 *       - AI Building Assessment + Contract + Scheduling sections
 *     - Right sidebar (sticky on lg+):
 *       - Customer card (homeowner avatar + name + Message / Call)
 *       - Job info card (budget / location / posted)
 *       - "You'll be paid" earnings breakdown
 *
 * Reuses existing data-bearing components where possible
 * (ContractManagement, JobPhotoUpload, JobScheduling, OnMyWayButton,
 * LocationSharing, BuildingAssessmentDisplay) and only re-skins the
 * page-level chrome around them. Those components are already
 * theme-aware via the prior Phase-4 commits.
 */

import { cleanAddress } from '@/lib/utils/location';
import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  MapPin,
  PoundSterling,
  Calendar,
  MessageCircle,
  Phone,
  ShieldCheck,
  Info,
} from 'lucide-react';
import { ContractManagement } from '@/app/jobs/[id]/components/ContractManagement';
import { JobScheduling } from '@/app/jobs/[id]/components/JobScheduling';
import { JobVisitHistory } from '@/components/scheduling/JobVisitHistory';
import { BuildingAssessmentDisplay } from '@/app/jobs/[id]/components/BuildingAssessmentDisplay';
import { JobPhotoUpload } from './JobPhotoUpload';
import type { ContractorJobAction } from '@mintenance/shared';
import { OnMyWayButton } from './OnMyWayButton';
import { LocationSharing } from './LocationSharing';
import { PrepareContractButton } from './PrepareContractButton';
import { PreArrivalChecklist } from './PreArrivalChecklist';
import { RunningLateButton } from './RunningLateButton';
import { JobIssueButton } from './JobIssueButton';
import { JobMapCard } from './JobMapCard';
import { ContractorTipsReceivedCard } from './ContractorTipsReceivedCard';
import { PreArrivalPhotoGallery } from './PreArrivalPhotoGallery';
import { StartChecklist } from './StartChecklist';
import type { ContractorPaymentPresentation } from '../payment-presentation';
import {
  platformFeeBreakdown,
  formatPlatformFeePercent,
} from '@mintenance/shared';

interface ProgressStep {
  label: string;
  state: 'pending' | 'current' | 'complete';
}

interface JobShape {
  id: string;
  title: string | null;
  description?: string | null;
  status: string | null;
  budget?: number | string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  created_at?: string | null;
  scheduled_start_date?: string | null;
  scheduled_end_date?: string | null;
  scheduled_duration_hours?: number | null;
}

interface HomeownerShape {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  profile_image_url?: string | null;
}

interface ContractShape {
  start_date: string | null;
  end_date: string | null;
}

export interface PropertyAccessShape {
  access_mode: 'key_safe' | 'smart_lock' | 'in_person' | null;
  /**
   * Sensitive — should ONLY be populated when the contractor is
   * allowed to see it (stage = ready_to_start | in_progress, and
   * ideally within 1h of scheduled start). The caller is responsible
   * for masking; this prop trusts what it receives.
   */
  key_safe_code: string | null;
  entry_secret_unavailable?: boolean;
  access_notes: string | null;
  stopcock_location: string | null;
  gas_isolator_location: string | null;
  consumer_unit_location: string | null;
}

// 2026-05-27 audit-81 P1: mirror the property_contacts row shape the
// job detail GET / mobile JobAccessCard already use, so the contractor
// can see who lives at / manages the property while en route.
export interface PropertyContactShape {
  id: string;
  name: string;
  contact_role: string;
  phone: string | null;
  email: string | null;
  unit_label: string | null;
  notes: string | null;
}

interface MintEditorialJobDetailViewProps {
  job: JobShape;
  homeowner: HomeownerShape | null;
  contract: ContractShape | null;
  property: PropertyAccessShape | null;
  // Optional so callers that don't have contacts loaded yet still
  // type-check cleanly (e.g. tests with old fixtures).
  propertyContacts?: PropertyContactShape[];
  contractStatus: string;
  currentStage: string;
  stageTitle: string;
  stageSubtitle: string;
  steps: ProgressStep[];
  payment: ContractorPaymentPresentation;
  escrowId: string | null;
  paymentHref?: string | null;
  caseHref?: string | null;
  windowPassed?: boolean;
  showStartChecklist?: boolean;
  disputeAction?: ContractorJobAction;
  pastVisit?: string | null;
  paymentAmounts?: {
    gross: number;
    fee: number | null;
    net: number | null;
    processing?: number | null;
  };
  jobPhotoUrls: string[];
  existingBeforePhotosCount?: number;
  buildingAssessment: unknown;
  userId: string;
  messageHref: string | null;
  /**
   * The contractor's effective platform fee rate (decimal, e.g. 0.05),
   * resolved server-side in page.tsx via
   * FeeCalculationService.resolveContractorTier — the SAME resolver the
   * escrow release charges with. Passed in rather than hardcoded so a
   * founding member sees their real 5%, not a literal. (2026-07-22 fix.)
   */
  platformFeeRate: number;
}

function formatGbp(amount: number) {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 0,
  }).format(amount);
}

function formatPostedDate(value: string | null | undefined) {
  if (!value) return null;
  return new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const STATUS_BADGE_VARIANT: Record<string, string> = {
  posted: 'badge-info',
  assigned: 'badge-warn',
  in_progress: 'badge-brand',
  completed: 'badge-ok',
  cancelled: 'badge-mute',
  disputed: 'badge-err',
};

function statusLabel(status: string | null): string {
  if (!status) return 'Posted';
  return status
    .split('_')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
}

export function MintEditorialJobDetailView({
  job,
  homeowner,
  property,
  propertyContacts,
  contractStatus,
  currentStage,
  stageTitle,
  stageSubtitle,
  steps,
  payment,
  escrowId,
  paymentHref,
  caseHref,
  windowPassed = false,
  showStartChecklist = false,
  disputeAction,
  pastVisit,
  paymentAmounts,
  jobPhotoUrls,
  existingBeforePhotosCount = 0,
  buildingAssessment,
  userId,
  messageHref,
  platformFeeRate,
}: MintEditorialJobDetailViewProps) {
  // 2026-05-27 audit-81 P1: filter the contact list to entries that
  // are at least nameable. Avoids rendering a "People at this
  // property" section header with empty rows when the homeowner has
  // started + abandoned a contact row.
  const contactList = (propertyContacts ?? []).filter((c) => !!c && !!c.name);
  const assessment =
    ((buildingAssessment as Record<string, unknown> | null)
      ?.assessment_data as Parameters<
      typeof BuildingAssessmentDisplay
    >[0]['assessment']) ?? null;
  const budgetNum =
    paymentAmounts?.gross ??
    (typeof job.budget === 'number'
      ? job.budget
      : job.budget
        ? parseFloat(String(job.budget))
        : 0);
  // Tier-aware, resolved server-side and passed in. formatPlatformFeePercent
  // + platformFeeBreakdown are the shared helpers mobile uses too, so the
  // label and the maths can never diverge across platforms.
  const feeBreakdown = platformFeeBreakdown(budgetNum, platformFeeRate);
  const isReleased = payment.kind === 'released';
  const hasRecordedAmounts =
    isReleased && paymentAmounts?.fee != null && paymentAmounts?.net != null;
  const platformFee = hasRecordedAmounts
    ? paymentAmounts.fee!
    : feeBreakdown.platformFee;
  const netToYou = hasRecordedAmounts
    ? paymentAmounts.net!
    : feeBreakdown.netToContractor;
  const homeownerName = homeowner
    ? `${homeowner.first_name || ''} ${homeowner.last_name || ''}`.trim() ||
      homeowner.email ||
      'Customer'
    : 'Customer';
  const homeownerInitials = homeownerName
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const badgeClass =
    STATUS_BADGE_VARIANT[job.status || 'posted'] || 'badge-info';

  return (
    <div className='col' style={{ gap: 20 }}>
      {/* Back link */}
      <div>
        <Link href='/contractor/jobs' className='btn btn-ghost btn-sm'>
          <ArrowLeft size={14} strokeWidth={1.75} />
          Back to jobs
        </Link>
      </div>

      {/* Header */}
      <div className='col' style={{ gap: 10 }}>
        <h1 className='t-h1'>{job.title || 'Untitled job'}</h1>
        <div
          className='row'
          style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}
        >
          <span className={`badge ${badgeClass}`}>
            {statusLabel(job.status)}
          </span>
          {job.location ? (
            <span
              className='t-meta'
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <MapPin size={12} strokeWidth={1.75} />
              {cleanAddress(job.location)}
            </span>
          ) : null}
          {job.created_at ? (
            <span
              className='t-meta'
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Calendar size={12} strokeWidth={1.75} />
              Posted {formatPostedDate(job.created_at)}
            </span>
          ) : null}
          {payment.kind !== 'pending' ? (
            <span
              className='t-meta'
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                color: 'var(--me-brand)',
                fontWeight: 600,
              }}
            >
              <ShieldCheck size={12} strokeWidth={1.75} aria-hidden />
              {payment.label}
            </span>
          ) : null}
        </div>
      </div>

      {/* Two-column body */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fit, minmax(min(100%, 390px), 1fr))',
          gap: 20,
          alignItems: 'start',
        }}
      >
        {/* ════════ LEFT MAIN COLUMN ════════ */}
        <div className='col' style={{ gap: 16 }}>
          {/* Job progress pill segments */}
          <div className='card card-pad'>
            <div className='col' style={{ gap: 14 }}>
              <h2 className='t-h3'>Job progress</h2>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${steps.length}, minmax(0,1fr))`,
                  overflowWrap: 'anywhere',
                  gap: 6,
                }}
              >
                {steps.map((step, idx) => (
                  <div key={idx} className='col' style={{ gap: 6 }}>
                    <div
                      style={{
                        height: 6,
                        borderRadius: 3,
                        background:
                          step.state === 'complete' || step.state === 'current'
                            ? 'var(--me-brand)'
                            : 'var(--me-bg-3)',
                        opacity: step.state === 'current' ? 0.75 : 1,
                      }}
                    />
                    <span
                      className='t-meta'
                      style={{
                        fontSize: 11,
                        fontWeight: step.state === 'current' ? 700 : 500,
                        color:
                          step.state === 'complete' || step.state === 'current'
                            ? 'var(--me-ink)'
                            : 'var(--me-ink-3)',
                      }}
                    >
                      {step.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Stage action card */}
          {job.status !== 'cancelled' && (
            <div
              id='start-checklist'
              className='card card-pad scroll-mt-24'
              style={{ borderLeft: '4px solid var(--me-brand)' }}
            >
              <div className='col' style={{ gap: 14 }}>
                <div className='col' style={{ gap: 4 }}>
                  <h2 className='t-h2'>{stageTitle}</h2>
                  <p className='t-body'>{stageSubtitle}</p>
                  {pastVisit && (
                    <p className='rounded-lg bg-amber-50 p-3 text-sm text-amber-950'>
                      Visit window passed. {pastVisit}
                    </p>
                  )}
                  {disputeAction && (
                    <p className='t-body'>{disputeAction.detail}</p>
                  )}
                  <div id='payment-status' className='scroll-mt-24'>
                    {caseHref && (
                      <Link href={caseHref} className='t-meta underline'>
                        View dispute
                      </Link>
                    )}
                    {paymentHref &&
                      (isReleased || payment.kind === 'release_pending') && (
                        <Link href={paymentHref} className='t-meta underline'>
                          View payment record
                        </Link>
                      )}
                  </div>
                </div>
                {showStartChecklist && (
                  <StartChecklist
                    funded={payment.funded}
                    beforePhotoCount={existingBeforePhotosCount}
                    windowPassed={windowPassed}
                  />
                )}

                {currentStage === 'contract_pending' ? (
                  <ContractManagement
                    jobId={job.id}
                    userRole='contractor'
                    userId={userId}
                  />
                ) : null}

                {(currentStage === 'ready_to_start' ||
                  currentStage === 'in_progress' ||
                  currentStage === 'completed') && (
                  <div id='before-photos'>
                    <JobPhotoUpload
                      jobId={job.id}
                      jobStatus={job.status || 'posted'}
                      existingBeforePhotosCount={existingBeforePhotosCount}
                      latitude={job.latitude ?? undefined}
                      longitude={job.longitude ?? undefined}
                      location={job.location ?? undefined}
                    />
                  </div>
                )}

                {currentStage === 'contract_preparing' && (
                  <div className='col' style={{ gap: 10 }}>
                    <PrepareContractButton
                      jobId={job.id}
                      jobTitle={job.title || 'Untitled job'}
                    />
                    {messageHref && (
                      <Link href={messageHref} className='block'>
                        <button
                          type='button'
                          className='btn btn-secondary'
                          style={{
                            width: '100%',
                            justifyContent: 'center',
                          }}
                        >
                          <MessageCircle size={15} strokeWidth={1.75} /> Message
                          homeowner
                        </button>
                      </Link>
                    )}
                  </div>
                )}

                {currentStage === 'awaiting_payment' &&
                  payment.kind === 'pending' &&
                  messageHref && (
                    <Link href={messageHref} className='block'>
                      <button
                        type='button'
                        className='btn btn-primary'
                        style={{ width: '100%', justifyContent: 'center' }}
                      >
                        <MessageCircle size={15} strokeWidth={1.75} /> Message
                        homeowner
                      </button>
                    </Link>
                  )}

                {/* Secondary actions — "I'm running late" + "Issue
                    with this job". Only shown once the work is
                    actually relevant (ready_to_start / in_progress).
                    At earlier stages the homeowner hasn't paid yet,
                    so a "running late" message is meaningless. */}
                {(currentStage === 'ready_to_start' ||
                  currentStage === 'in_progress') && (
                  <div
                    className='row'
                    style={{
                      gap: 8,
                      flexWrap: 'wrap',
                      paddingTop: 6,
                      borderTop: '1px solid var(--me-line-2)',
                      marginTop: 4,
                    }}
                  >
                    <RunningLateButton jobId={job.id} />
                    <JobIssueButton jobId={job.id} escrowId={escrowId} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Pre-arrival photo gallery — hero + thumb strip + lightbox.
              Mounted at the stages where the contractor is heading out or
              mid-job and may want to confirm "before" state quickly. The
              Customer brief below still shows the same photos as part of
              the deeper context, but this hero is the eye-level "what
              you'll find" preview. */}
          {(currentStage === 'ready_to_start' ||
            currentStage === 'in_progress') &&
          jobPhotoUrls.length > 0 ? (
            <PreArrivalPhotoGallery
              jobPhotoUrls={jobPhotoUrls}
              jobTitle={job.title || 'Job'}
            />
          ) : null}

          {/* Customer brief */}
          {(job.description ||
            jobPhotoUrls.length > 0 ||
            (job.status === 'completed' && !!assessment)) && (
            <div className='card card-pad'>
              <div className='col' style={{ gap: 12 }}>
                <h2 className='t-h3'>Customer brief</h2>
                {job.status === 'completed' && assessment && (
                  <BuildingAssessmentDisplay
                    historical
                    assessment={assessment}
                    photoUrls={jobPhotoUrls}
                  />
                )}
                {job.description ? (
                  <p
                    className='t-body'
                    style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}
                  >
                    {job.description}
                  </p>
                ) : null}
                {jobPhotoUrls.length > 0 ? (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        'repeat(auto-fill, minmax(120px, 1fr))',
                      gap: 8,
                    }}
                  >
                    {jobPhotoUrls.slice(0, 6).map((url, idx) => (
                      <div
                        key={idx}
                        style={{
                          aspectRatio: '4 / 3',
                          borderRadius: 10,
                          overflow: 'hidden',
                          background: 'var(--me-bg-2)',
                          border: '1px solid var(--me-line)',
                          position: 'relative',
                        }}
                      >
                        <Image
                          src={url}
                          alt={`Job photo ${idx + 1}`}
                          fill
                          sizes='(max-width: 768px) 50vw, 200px'
                          style={{ objectFit: 'cover' }}
                        />
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {/* Pre-arrival checklist — hidden when there are no items
              (component renders null), so the homeowner controls
              whether this slot appears. */}
          <PreArrivalChecklist jobId={job.id} />

          {/* AI Building Assessment */}
          {job.status !== 'completed' &&
            (assessment || jobPhotoUrls.length > 0) && (
              <BuildingAssessmentDisplay
                assessment={assessment}
                jobId={job.id}
                photoUrls={jobPhotoUrls}
              />
            )}

          {/* Contract summary (when signed) */}
          {currentStage !== 'contract_pending' &&
            (currentStage === 'awaiting_payment' ||
              currentStage === 'waiting_to_start' ||
              currentStage === 'ready_to_start' ||
              currentStage === 'in_progress' ||
              currentStage === 'completed') && (
              <div className='card card-pad'>
                <div className='col' style={{ gap: 10 }}>
                  <div className='between' style={{ alignItems: 'center' }}>
                    <h3 className='t-h3'>Contract</h3>
                    <span className='badge badge-ok'>Signed</span>
                  </div>
                  <ContractManagement
                    jobId={job.id}
                    userRole='contractor'
                    userId={userId}
                  />
                </div>
              </div>
            )}

          {/* Scheduling */}
          <JobVisitHistory jobId={job.id} role='contractor' />
          {(currentStage === 'waiting_to_start' ||
            currentStage === 'ready_to_start' ||
            currentStage === 'in_progress') && (
            <div>
              <JobScheduling
                jobId={job.id}
                userRole='contractor'
                userId={userId}
                currentSchedule={{
                  scheduled_start_date: job.scheduled_start_date ?? null,
                  scheduled_end_date: job.scheduled_end_date ?? null,
                  scheduled_duration_hours:
                    job.scheduled_duration_hours || null,
                }}
                contractStatus={
                  contractStatus as 'none' | 'pending' | 'accepted' | undefined
                }
              />
            </div>
          )}

          {/* Travel is available only after the same waiting-to-start gates as work. */}
          {(currentStage === 'awaiting_payment' ||
            currentStage === 'waiting_to_start' ||
            currentStage === 'ready_to_start' ||
            currentStage === 'in_progress') && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: 12,
              }}
            >
              <OnMyWayButton jobId={job.id} contractorId={userId} />
              <LocationSharing jobId={job.id} contractorId={userId} />
            </div>
          )}
        </div>

        {/* ════════ RIGHT SIDEBAR ════════ */}
        <aside className='col' style={{ gap: 12, position: 'sticky', top: 20 }}>
          {/* Customer card */}
          {homeowner ? (
            <div className='card card-pad'>
              <div className='col' style={{ gap: 12 }}>
                <div className='row' style={{ gap: 12, alignItems: 'center' }}>
                  {homeowner.profile_image_url ? (
                    <Image
                      src={homeowner.profile_image_url}
                      alt={homeownerName}
                      width={44}
                      height={44}
                      className='avatar avatar-md'
                      style={{ objectFit: 'cover' }}
                    />
                  ) : (
                    <span
                      className='avatar avatar-md'
                      style={{
                        background: 'var(--me-brand-soft)',
                        color: 'var(--me-brand)',
                        fontWeight: 700,
                      }}
                    >
                      {homeownerInitials}
                    </span>
                  )}
                  <div className='col' style={{ gap: 2, flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>
                      {homeownerName}
                    </span>
                    <span className='t-meta'>Homeowner</span>
                  </div>
                </div>

                <div className='row' style={{ gap: 8 }}>
                  {messageHref ? (
                    <Link
                      href={messageHref}
                      className='btn btn-secondary btn-sm'
                      style={{ flex: 1, justifyContent: 'center' }}
                    >
                      <MessageCircle size={13} strokeWidth={1.75} />
                      Message
                    </Link>
                  ) : null}
                  {homeowner.phone ? (
                    <a
                      href={`tel:${homeowner.phone}`}
                      className='btn btn-secondary btn-sm'
                      style={{ flex: 1, justifyContent: 'center' }}
                    >
                      <Phone size={13} strokeWidth={1.75} />
                      Call
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {/* Job info — Budget meta removed 2026-05-22; contractors set
              their own price on each bid. */}
          <div className='card card-pad'>
            <div className='col' style={{ gap: 12 }}>
              <h3 className='t-h3'>Job details</h3>
              <div className='col' style={{ gap: 10 }}>
                {job.location ? (
                  <div
                    className='between'
                    style={{ alignItems: 'flex-start', gap: 12 }}
                  >
                    <span className='t-meta'>Location</span>
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 500,
                        textAlign: 'right',
                        maxWidth: '60%',
                      }}
                    >
                      {cleanAddress(job.location)}
                    </span>
                  </div>
                ) : null}
                {job.created_at ? (
                  <div className='between'>
                    <span className='t-meta'>Posted</span>
                    <span style={{ fontSize: 13, fontWeight: 500 }}>
                      {formatPostedDate(job.created_at)}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Map + Navigate — shown when the job has either explicit
              lat/lng or a location string we can hand to Google/Apple
              Maps. Tap "Navigate" opens the OS-default maps app with
              turn-by-turn directions from the contractor's current
              location. */}
          <JobMapCard
            jobLatitude={job.latitude}
            jobLongitude={job.longitude}
            jobLocation={cleanAddress(job.location)}
          />

          {/* Access details — uses the property fields from migration
              20260520000003. When the homeowner has set the access mode
              on /properties/[id], the contractor sees it here without
              having to chase via chat. Key safe code is only surfaced
              once the contractor is on a job stage that needs it
              (ready_to_start / in_progress) — the page-level fetch
              should mask it before this view ever sees the value
              (defence-in-depth for any future client-side hydration). */}
          {/* 2026-05-27 audit-81 P2: open the card if ANY usable
              access field is set. Previously the gate only checked
              access_mode / access_notes / stopcock_location, so a
              homeowner who filled only gas_isolator or consumer_unit
              location saw the contractor render the fallback
              "Homeowner hasn't set default access yet" copy. The
              card body itself already handles missing subfields
              gracefully; the gate just needs to widen. property
              contacts also force-open the card so the contractor
              still gets the tenant/keyholder list when access info
              is sparse. */}
          {property?.access_mode ||
          property?.access_notes ||
          property?.stopcock_location ||
          property?.gas_isolator_location ||
          property?.consumer_unit_location ||
          contactList.length > 0 ? (
            <div className='card card-pad'>
              <div className='col' style={{ gap: 10 }}>
                <div className='row' style={{ gap: 8, alignItems: 'center' }}>
                  <Info
                    size={14}
                    strokeWidth={1.75}
                    style={{ color: 'var(--me-brand)' }}
                  />
                  <h3 className='t-h3' style={{ margin: 0 }}>
                    Access details
                  </h3>
                </div>

                {property?.access_mode ? (
                  <div className='col' style={{ gap: 4 }}>
                    <span className='t-meta'>How to get in</span>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>
                      {property.access_mode === 'key_safe'
                        ? 'Key safe'
                        : property.access_mode === 'smart_lock'
                          ? 'Smart lock'
                          : 'Homeowner will be home'}
                    </span>
                  </div>
                ) : null}

                {/* 2026-05-27 audit-81 P2: trust the server-side
                    mask. page.tsx already runs canRevealKeySafeCode()
                    (the shared 1h-before-start window, also used by
                    the mobile job-detail API), and only populates
                    this prop when the rule says reveal. Re-checking
                    `currentStage` here let the component diverge
                    from the shared helper and from mobile — e.g.,
                    the server could say "reveal" inside the 1h
                    window on `status='assigned'`, but the component
                    would suppress until the stage flipped to
                    ready_to_start. Render whenever the prop is
                    present. */}
                {property?.key_safe_code ? (
                  <div className='col' style={{ gap: 4 }}>
                    <span className='t-meta'>Lock-box code</span>
                    <span
                      style={{
                        fontFamily: 'monospace',
                        fontSize: 18,
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                        color: 'var(--me-brand)',
                      }}
                    >
                      {property.key_safe_code}
                    </span>
                  </div>
                ) : property?.access_mode === 'key_safe' &&
                  !property.entry_secret_unavailable ? (
                  <div className='col' style={{ gap: 4 }}>
                    <span className='t-meta'>Lock-box code</span>
                    <span className='t-meta'>
                      Reveals within 1 hour of your scheduled start.
                    </span>
                  </div>
                ) : null}

                {property?.access_notes ? (
                  <div className='col' style={{ gap: 4 }}>
                    <span className='t-meta'>Notes from homeowner</span>
                    <p
                      className='t-body'
                      style={{
                        fontSize: 13,
                        whiteSpace: 'pre-wrap',
                        lineHeight: 1.5,
                      }}
                    >
                      {property.access_notes}
                    </p>
                  </div>
                ) : null}

                {(property?.stopcock_location ||
                  property?.gas_isolator_location ||
                  property?.consumer_unit_location) && (
                  <div
                    className='col'
                    style={{
                      gap: 6,
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--me-bg-2)',
                      marginTop: 4,
                    }}
                  >
                    <span className='t-meta' style={{ fontWeight: 600 }}>
                      Stopcock & isolators
                    </span>
                    {property.stopcock_location ? (
                      <span style={{ fontSize: 12 }}>
                        Water stopcock: {property.stopcock_location}
                      </span>
                    ) : null}
                    {property.gas_isolator_location ? (
                      <span style={{ fontSize: 12 }}>
                        Gas isolator: {property.gas_isolator_location}
                      </span>
                    ) : null}
                    {property.consumer_unit_location ? (
                      <span style={{ fontSize: 12 }}>
                        Consumer unit: {property.consumer_unit_location}
                      </span>
                    ) : null}
                  </div>
                )}

                {/* 2026-05-27 audit-81 P1: People at this property —
                    mirrors mobile JobAccessCard's contact list so a
                    web contractor en route or on site can reach the
                    tenant / keyholder / emergency contact / managing
                    agent without chasing the homeowner. */}
                {contactList.length > 0 && (
                  <div
                    className='col'
                    style={{
                      gap: 8,
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--me-bg-2)',
                      marginTop: 4,
                    }}
                  >
                    <span className='t-meta' style={{ fontWeight: 600 }}>
                      People at this property
                    </span>
                    {contactList.map((c) => {
                      const roleLabel =
                        c.contact_role === 'tenant'
                          ? 'Tenant'
                          : c.contact_role === 'keyholder'
                            ? 'Keyholder'
                            : c.contact_role === 'emergency_contact'
                              ? 'Emergency contact'
                              : c.contact_role === 'managing_agent'
                                ? 'Managing agent'
                                : c.contact_role;
                      return (
                        <div key={c.id} className='col' style={{ gap: 2 }}>
                          <span style={{ fontSize: 13, fontWeight: 600 }}>
                            {c.name}
                            {c.unit_label ? ` — ${c.unit_label}` : ''}
                          </span>
                          <span className='t-meta' style={{ fontSize: 11 }}>
                            {roleLabel}
                          </span>
                          {!c.phone && !c.email && (
                            <p role='status' className='t-meta'>
                              Contact details missing — ask the homeowner to add
                              a phone number or email.
                            </p>
                          )}
                          {c.phone ? (
                            <a
                              href={`tel:${c.phone}`}
                              style={{ fontSize: 12, color: 'var(--me-brand)' }}
                            >
                              {c.phone}
                            </a>
                          ) : null}
                          {c.email ? (
                            <a
                              href={`mailto:${c.email}`}
                              style={{ fontSize: 12, color: 'var(--me-brand)' }}
                            >
                              {c.email}
                            </a>
                          ) : null}
                          {c.notes ? (
                            <span
                              style={{
                                fontSize: 12,
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {c.notes}
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            // Fallback: no access info on file → tell the contractor to ask.
            <div
              className='card'
              style={{
                padding: 12,
                background: 'var(--me-bg-2)',
                borderColor: 'var(--me-line)',
              }}
            >
              <div
                className='row'
                style={{ gap: 10, alignItems: 'flex-start' }}
              >
                <Info
                  size={16}
                  strokeWidth={1.75}
                  style={{
                    color: 'var(--me-warm)',
                    marginTop: 2,
                    flexShrink: 0,
                  }}
                />
                <div className='col' style={{ gap: 4 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>
                    Access details
                  </span>
                  <p className='t-body' style={{ fontSize: 13 }}>
                    Homeowner hasn&apos;t set default access yet. Confirm how to
                    get in via the message thread before you set off.
                  </p>
                  {messageHref ? (
                    <Link
                      href={messageHref}
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: 'var(--me-brand)',
                        textDecoration: 'underline',
                      }}
                    >
                      Open conversation →
                    </Link>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {/* You'll be paid */}
          {budgetNum > 0 && payment.kind !== 'refunded' ? (
            <div className='card card-pad'>
              <div className='col' style={{ gap: 12 }}>
                <div className='row' style={{ gap: 8, alignItems: 'center' }}>
                  <PoundSterling
                    size={16}
                    strokeWidth={1.75}
                    style={{ color: 'var(--me-brand)' }}
                  />
                  <h3 className='t-h3' style={{ margin: 0 }}>
                    {isReleased ? 'Released earnings' : 'Estimated earnings'}
                  </h3>
                </div>
                <div className='col' style={{ gap: 8 }}>
                  <div className='between'>
                    <span className='t-meta'>
                      {paymentAmounts
                        ? 'Customer payment amount'
                        : 'Job amount'}
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 500 }}>
                      {formatGbp(budgetNum)}
                    </span>
                  </div>
                  <div className='between'>
                    <span className='t-meta'>
                      {hasRecordedAmounts
                        ? 'Recorded Mintenance fee'
                        : `Mintenance fee (${formatPlatformFeePercent(platformFeeRate)}, minimum 50p)`}
                    </span>
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 500,
                        color: 'var(--me-ink-2)',
                      }}
                    >
                      −{formatGbp(platformFee)}
                    </span>
                  </div>
                  <div
                    style={{
                      borderTop: '1px solid var(--me-line)',
                      paddingTop: 8,
                      marginTop: 4,
                    }}
                    className='between'
                  >
                    <span style={{ fontSize: 13, fontWeight: 700 }}>
                      {hasRecordedAmounts
                        ? 'Recorded contractor entitlement'
                        : 'Estimated contractor entitlement'}
                    </span>
                    <span
                      style={{
                        fontSize: 18,
                        fontWeight: 700,
                        color: 'var(--me-brand)',
                      }}
                    >
                      {formatGbp(netToYou)}
                    </span>
                  </div>
                </div>
                <p className='t-meta'>
                  Customer payment funds the job. Stripe processing is a
                  separate platform charge:{' '}
                  {paymentAmounts?.processing != null
                    ? formatGbp(paymentAmounts.processing)
                    : 'not yet recorded here'}
                  . It is not an extra deduction from this displayed
                  entitlement. The platform balance and a bank payout are
                  separate amounts.
                </p>
                {paymentHref && payment.kind !== 'disputed' && (
                  <Link href={paymentHref} className='t-meta underline'>
                    Check transfer and bank payout status
                  </Link>
                )}
                <p
                  className='t-meta'
                  style={{
                    color: isReleased ? 'var(--me-ok)' : 'var(--me-ink-3)',
                  }}
                >
                  {payment.detail}
                </p>
              </div>
            </div>
          ) : null}

          {/* Tips received — homeowner-side TipJarCard mirror. Only
              renders on completed jobs, and only when there's at least
              one completed tip (silence if the homeowner didn't tip).
              See ContractorTipsReceivedCard for the empty-state policy. */}
          {currentStage === 'completed' ? (
            <ContractorTipsReceivedCard jobId={job.id} />
          ) : null}
        </aside>
      </div>
    </div>
  );
}
