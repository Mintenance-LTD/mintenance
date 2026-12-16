import { contractorPaymentHref } from '@/lib/contractor/payment-links';
import { StartChecklist } from './components/StartChecklist';
import { cleanAddress } from '@/lib/utils/location';
import { hasEarlyStartRequest } from '@/lib/services/contracts/early-start';
import { workStartRestriction } from '@/lib/services/contracts/work-start';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { getCurrentUserFromCookies } from '@/lib/auth';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { PropertyEntryUnavailableNotice } from '@/components/properties/PropertyEntryUnavailableNotice';
import { readPropertyEntryForDisplay } from '@/lib/services/property-entry-secret';
import { resignJobStorageUrls } from '@/lib/api/job-storage';
import { canRevealKeySafeCode } from '@/lib/services/jobs/key-safe-reveal';
import { redirect } from 'next/navigation';
import React from 'react';
import { hasExplicitObligations } from '@/lib/services/contracts/explicit-obligations';
import { theme } from '@/lib/theme';
import { MapPin, MessageCircle, ArrowLeft } from 'lucide-react';
import { ContractManagement } from '@/app/jobs/[id]/components/ContractManagement';
import { LocationSharing } from './components/LocationSharing';
import { JobScheduling } from '@/app/jobs/[id]/components/JobScheduling';
import { JobVisitHistory } from '@/components/scheduling/JobVisitHistory';
import { Card } from '@/components/ui/Card.unified';
import { Button } from '@/components/ui/Button';
import Link from 'next/link';
import { JobPhotoUpload } from './components/JobPhotoUpload';
import {
  contractorJobAction,
  contractorVisitWindow,
  pastContractorVisitMessage,
} from '@mintenance/shared';
import { disputeHref } from '@/lib/disputes/presentation';
import { OnMyWayButton } from './components/OnMyWayButton';
import { PrepareContractButton } from './components/PrepareContractButton';
import { BuildingAssessmentDisplay } from '@/app/jobs/[id]/components/BuildingAssessmentDisplay';
import { JobInfoSidebar } from './components/JobInfoSidebar';
import { JobProgressStepper } from './components/JobProgressStepper';
import { MintEditorialJobDetailView } from './components/MintEditorialJobDetailView';
import { FeeCalculationService } from '@/lib/services/payment/FeeCalculationService';
import { platformFeeRateForTier } from '@mintenance/shared';
import { contractorPaymentPresentation } from './payment-presentation';
import {
  JOB_STATUS_CONFIG,
  buildContractorProgressSteps,
  contractorStageUsesPaymentMessage,
  determineStage,
  getStageConfig,
} from './stage-helpers';

export const metadata: Metadata = {
  title: 'Job Details | Mintenance',
  description:
    'View and manage your assigned job details, progress, scheduling, and homeowner communication.',
};

export default async function ContractorJobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = await params;
  const user = await getCurrentUserFromCookies();

  if (!user || user.role !== 'contractor') {
    redirect('/login');
  }

  const { data: job, error: jobError } = await serverSupabase
    .from('jobs')
    .select('*')
    .eq('id', resolvedParams.id)
    .single();

  if (jobError || !job) {
    redirect('/contractor/jobs');
  }

  if (job.contractor_id !== user.id) {
    redirect(`/contractor/bid/${resolvedParams.id}/details`);
  }

  const { data: homeowner } = job.homeowner_id
    ? await serverSupabase
        .from('profiles')
        .select('id, first_name, last_name, email, phone, profile_image_url')
        .eq('id', job.homeowner_id)
        .single()
    : { data: null };

  // Fetch property access details when the job is linked to a
  // property. Surfaces "Access details" on the contractor sidebar so
  // the contractor doesn't have to chase the homeowner over chat.
  // Columns added in migration 20260520000003. On installs where the
  // migration hasn't run yet the SELECT errors out (column does not
  // exist) — catch that and fall back to null so the view renders the
  // generic "ask the homeowner in chat" placeholder instead of
  // crashing the whole page.
  let property: Record<string, unknown> | null = null;
  // 2026-05-27 audit-81 P1: also fetch property_contacts so the
  // contractor's "Access & contacts" card can render the tenant /
  // keyholder / emergency_contact / managing_agent list the
  // homeowner attached on /properties/[id]. Mobile already gets
  // this via /api/jobs/[id] (audit-30 P1), but the web contractor
  // page reads the DB directly and was silently dropping it.
  // property_contacts RLS only grants SELECT to owner/admin, so use
  // serverSupabase scoped by property_id — matches how the job-GET
  // route fetches them.
  type PropertyContactRow = {
    id: string;
    name: string;
    contact_role: string;
    phone: string | null;
    email: string | null;
    unit_label: string | null;
    notes: string | null;
  };
  let propertyContacts: PropertyContactRow[] = [];
  if (job.property_id) {
    const propertyResult = await serverSupabase
      .from('properties')
      .select(
        'id, access_mode, key_safe_code, access_notes, stopcock_location, gas_isolator_location, consumer_unit_location'
      )
      .eq('id', job.property_id)
      .maybeSingle();
    if (!propertyResult.error && propertyResult.data) {
      property = propertyResult.data as Record<string, unknown>;
    }

    const { data: contactRows } = await serverSupabase
      .from('property_contacts')
      .select('id, name, contact_role, phone, email, unit_label, notes')
      .eq('property_id', job.property_id)
      .eq('is_active', true)
      .order('contact_role', { ascending: true })
      .order('name', { ascending: true });
    if (contactRows) {
      propertyContacts = contactRows as PropertyContactRow[];
    }
  }

  const { data: contract } = await serverSupabase
    .from('contracts')
    .select(
      'id, status, contractor_signed_at, homeowner_signed_at, start_date, end_date, cancellation_deadline, cancellation_requested_at, terms'
    )
    .eq('job_id', resolvedParams.id)
    .neq('status', 'cancelled')
    .single();

  let earlyStartRequested = false;
  if (contract?.status === 'accepted') {
    earlyStartRequested = await hasEarlyStartRequest(contract.id);
  }
  const startRestriction = workStartRestriction(contract, earlyStartRequested);

  const contractStatus = !contract
    ? 'none'
    : contract.status === 'accepted' ||
        (contract.contractor_signed_at && contract.homeowner_signed_at)
      ? 'accepted'
      : contract.status === 'draft' ||
          (!contract.contractor_signed_at &&
            !contract.homeowner_signed_at &&
            !hasExplicitObligations(contract.terms))
        ? 'none' // Draft contracts are treated as "not prepared yet"
        : 'pending';

  const { data: escrowRows, error: escrowError } = await serverSupabase
    .from('escrow_transactions')
    .select(
      'id, status, amount, platform_fee, contractor_payout, stripe_processing_fee, homeowner_approval, admin_hold_status'
    )
    .eq('job_id', resolvedParams.id)
    .eq('payee_id', user.id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });

  const disputedPayment = escrowRows?.find((row) => row.status === 'disputed');
  const escrowTransaction =
    disputedPayment ??
    (job.status === 'assigned'
      ? escrowRows?.find((row) => row.status === 'held')
      : undefined) ??
    escrowRows?.[0];

  const payment = contractorPaymentPresentation({
    status: escrowTransaction?.status,
    adminHold: escrowTransaction?.admin_hold_status,
    homeownerApproved: escrowTransaction?.homeowner_approval,
    jobStatus: job.status,
    unavailable: Boolean(escrowError),
  });

  // Fetch job photos for AI assessment display.
  // Re-sign Job-storage URLs at render time — the bucket is now private
  // (2026-04-17 storage-hardening migration), so legacy public URLs 404
  // and old signed URLs eventually expire.
  const { data: jobAttachments } = await serverSupabase
    .from('job_attachments')
    .select('file_url')
    .eq('job_id', resolvedParams.id)
    .eq('file_type', 'image')
    .order('uploaded_at', { ascending: false });

  const jobPhotoUrls = await resignJobStorageUrls(
    (jobAttachments ?? []).map((a: { file_url: string | null }) => a.file_url),
    user.id
  );

  // Fetch AI building assessment if one exists
  const { data: buildingAssessment } = await serverSupabase
    .from('building_assessments')
    .select('*')
    .eq('job_id', resolvedParams.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  // 2026-05-25 audit-P0-3: count existing before-photos so JobPhotoUpload
  // can enable "Start Job" on a return visit. Without this, the button is
  // gated on local component state (uploadedPhotos.length > 0) which only
  // increments after a fresh upload IN this session — a contractor who
  // uploaded photos yesterday sees the button disabled today.
  const { count: existingBeforePhotosCount } = await serverSupabase
    .from('job_photos_metadata')
    .select('id', { count: 'exact', head: true })
    .eq('job_id', resolvedParams.id)
    .eq('photo_type', 'before');

  const action = contractorJobAction({
    jobStatus: job.status,
    contractStatus: contract?.status,
    homeownerSigned: !!contract?.homeowner_signed_at,
    paymentStatus: escrowTransaction?.status,
    paymentHold: escrowTransaction?.admin_hold_status,
    disputeEscrowId: disputedPayment?.id,
    startRestriction,
    hasBeforePhoto: (existingBeforePhotosCount ?? 0) > 0,
    unavailable: !!escrowError,
  });
  const visitWindow = contractorVisitWindow(
    job.scheduled_start_date,
    job.scheduled_end_date
  );
  const pastVisit =
    job.status === 'assigned' && visitWindow?.passed
      ? `${visitWindow.label}. ${pastContractorVisitMessage(action)}`
      : null;

  const currentStage = determineStage(
    job.status || 'posted',
    contractStatus,
    payment.funded,
    startRestriction === null &&
      payment.kind === 'held' &&
      escrowTransaction?.status === 'held'
  );
  const stageConfig = {
    ...getStageConfig(currentStage),
    ...(action?.kind === 'dispute'
      ? { title: action.label, subtitle: 'Payment release is paused.' }
      : {}),
    ...(currentStage === 'ready_to_start' &&
    (action?.kind === 'start' || action?.kind === 'photos')
      ? {
          title: action.label,
          subtitle:
            action.kind === 'start'
              ? 'Payment is secured and before photos are on file. Confirm access with the homeowner before starting.'
              : 'Payment is secured. Upload at least one before photo to enable Start job.',
        }
      : {}),
    ...(currentStage === 'contract_pending'
      ? contract?.status === 'pending_contractor'
        ? {
            title: 'Your signature is next',
            subtitle:
              'The homeowner has signed. Review the agreed terms and sign below.',
          }
        : {
            title: 'Waiting for the homeowner’s signature',
            subtitle:
              'The homeowner signs first. Your signature action becomes available afterwards.',
          }
      : {}),
    ...(currentStage === 'waiting_to_start' && startRestriction
      ? { subtitle: startRestriction }
      : {}),
    ...(currentStage === 'ready_to_start'
      ? {
          title: 'Review start checklist',
          subtitle: 'Check the work window and before photos before starting.',
        }
      : {}),
    ...(contractorStageUsesPaymentMessage(currentStage, payment)
      ? { title: payment.label, subtitle: payment.detail }
      : {}),
  };
  const windowPassed = Date.parse(job.scheduled_end_date ?? '') < Date.now();
  const showStartChecklist = [
    'awaiting_payment',
    'waiting_to_start',
    'ready_to_start',
  ].includes(currentStage);
  const paymentHref =
    escrowTransaction && contractorPaymentHref(escrowTransaction.id);
  const caseHref =
    escrowTransaction?.status === 'disputed'
      ? disputeHref(escrowTransaction.id)
      : null;

  const currentStatus =
    JOB_STATUS_CONFIG[job.status || 'posted'] || JOB_STATUS_CONFIG.posted;

  const steps = buildContractorProgressSteps({
    jobStatus: job.status || 'posted',
    contractStatus,
    currentStage,
    payment,
  });

  const messageHref = homeowner
    ? `/contractor/messages?jobId=${resolvedParams.id}`
    : null;

  // Server-side theme detection — render the Mint Editorial layout
  // when the `mintenance-theme=mint-editorial` cookie is present. The
  // contractor /layout.tsx already branches on the same cookie key to
  // mount MintEditorialContractorShell, so we re-use the same approach
  // here without a client hydration round-trip.
  const cookieStore = await cookies();
  const isMintEditorial =
    cookieStore.get('mintenance-theme')?.value === 'mint-editorial';

  // Access-info defence-in-depth: the key_safe_code field on
  // `properties` is the most sensitive piece on this page. Migration
  // 20260520000003 + the homeowner-facing copy promise the same rule:
  // reveal to the contractor "within 1h of the scheduled job start",
  // not "on contract acceptance". The previous gate
  // (`stage === 'ready_to_start' || 'in_progress'`) fired the
  // moment escrow funded — which can be days before the visit. The
  // shared `canRevealKeySafeCode` helper matches the documented rule
  // and is reused by the mobile job-detail API so contractors get
  // consistent behaviour on both surfaces.
  const canSeeKeySafeCode = canRevealKeySafeCode({
    status: job.status,
    scheduled_start_date: job.scheduled_start_date,
  });
  const entry =
    property && canSeeKeySafeCode
      ? await readPropertyEntryForDisplay(job.property_id, user.id, job.id)
      : { code: null, unavailable: false };
  const safeProperty = property
    ? {
        access_mode: (property as Record<string, unknown>).access_mode as
          | 'key_safe'
          | 'smart_lock'
          | 'in_person'
          | null,
        key_safe_code: entry.code,
        entry_secret_unavailable: entry.unavailable,
        access_notes:
          ((property as Record<string, unknown>).access_notes as
            | string
            | null) ?? null,
        stopcock_location:
          ((property as Record<string, unknown>).stopcock_location as
            | string
            | null) ?? null,
        gas_isolator_location:
          ((property as Record<string, unknown>).gas_isolator_location as
            | string
            | null) ?? null,
        consumer_unit_location:
          ((property as Record<string, unknown>).consumer_unit_location as
            | string
            | null) ?? null,
      }
    : null;

  // Resolve THIS contractor's effective fee rate with the same resolver
  // the escrow release charges with, so the "You'll be paid" panel shows
  // their real tier rate (e.g. 5% for a founding member) rather than a
  // hardcoded 8%. (2026-07-22 fee-consistency fix.)
  const platformFeeRate = platformFeeRateForTier(
    await FeeCalculationService.resolveContractorTier(user.id)
  );

  if (isMintEditorial) {
    return (
      <>
        <PropertyEntryUnavailableNotice unavailable={entry.unavailable} />
        <MintEditorialJobDetailView
          job={{
            id: job.id,
            title: job.title ?? null,
            description: job.description ?? null,
            status: job.status ?? null,
            budget: job.budget ?? null,
            location: job.location ?? null,
            latitude: job.latitude ?? null,
            longitude: job.longitude ?? null,
            created_at: job.created_at ?? null,
            scheduled_start_date: job.scheduled_start_date ?? null,
            scheduled_end_date: job.scheduled_end_date ?? null,
            scheduled_duration_hours: job.scheduled_duration_hours ?? null,
          }}
          homeowner={homeowner}
          contract={
            contract
              ? {
                  start_date: contract.start_date ?? null,
                  end_date: contract.end_date ?? null,
                }
              : null
          }
          property={safeProperty}
          propertyContacts={propertyContacts}
          contractStatus={contractStatus}
          currentStage={currentStage}
          stageTitle={stageConfig.title}
          stageSubtitle={stageConfig.subtitle}
          steps={steps.map((s) => ({
            label: s.label,
            state: s.completed
              ? ('complete' as const)
              : s.active
                ? ('current' as const)
                : ('pending' as const),
          }))}
          payment={payment}
          escrowId={escrowTransaction?.id ?? null}
          paymentHref={paymentHref}
          caseHref={caseHref}
          windowPassed={windowPassed}
          showStartChecklist={showStartChecklist}
          disputeAction={action?.kind === 'dispute' ? action : undefined}
          pastVisit={pastVisit}
          paymentAmounts={
            escrowTransaction
              ? {
                  gross: Number(escrowTransaction.amount),
                  processing:
                    escrowTransaction.stripe_processing_fee == null
                      ? null
                      : Number(escrowTransaction.stripe_processing_fee),
                  fee:
                    escrowTransaction.platform_fee === null
                      ? null
                      : Number(escrowTransaction.platform_fee),
                  net:
                    escrowTransaction.contractor_payout === null
                      ? null
                      : Number(escrowTransaction.contractor_payout),
                }
              : undefined
          }
          jobPhotoUrls={jobPhotoUrls}
          existingBeforePhotosCount={existingBeforePhotosCount ?? 0}
          buildingAssessment={buildingAssessment}
          userId={user.id}
          messageHref={messageHref}
          platformFeeRate={platformFeeRate}
        />
      </>
    );
  }

  return (
    <div style={{ width: '100%', maxWidth: '100%', margin: 0, padding: 0 }}>
      <PropertyEntryUnavailableNotice unavailable={entry.unavailable} />
      {/* Back Navigation */}
      <div style={{ marginBottom: theme.spacing[4] }}>
        <Link
          href='/contractor/jobs'
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: theme.spacing[2],
            fontSize: theme.typography.fontSize.sm,
            fontWeight: theme.typography.fontWeight.medium,
            color: theme.colors.textSecondary,
            textDecoration: 'none',
            padding: `${theme.spacing[2]} ${theme.spacing[3]}`,
            borderRadius: theme.borderRadius.lg,
          }}
        >
          <ArrowLeft className='h-4 w-4' />
          Back to Jobs
        </Link>
      </div>

      {/* Header */}
      <div style={{ marginBottom: theme.spacing[6] }}>
        <h1
          style={{
            margin: 0,
            marginBottom: theme.spacing[3],
            fontSize: theme.typography.fontSize['3xl'],
            fontWeight: theme.typography.fontWeight.bold,
            color: theme.colors.textPrimary,
            letterSpacing: '-0.02em',
          }}
        >
          {job.title || 'Untitled Job'}
        </h1>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: theme.spacing[3],
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              padding: `${theme.spacing[2]} ${theme.spacing[4]}`,
              borderRadius: theme.borderRadius.full,
              backgroundColor: currentStatus.color + '20',
              color: currentStatus.color,
              fontSize: theme.typography.fontSize.sm,
              fontWeight: theme.typography.fontWeight.semibold,
              display: 'inline-flex',
              alignItems: 'center',
              gap: theme.spacing[2],
              border: `1px solid ${currentStatus.color}30`,
            }}
          >
            {React.createElement(currentStatus.icon, {
              className: 'h-4 w-4',
              style: { color: currentStatus.color },
            })}
            {currentStatus.label}
          </span>
          {job.location && (
            <p
              style={{
                margin: 0,
                fontSize: theme.typography.fontSize.sm,
                color: theme.colors.textSecondary,
                display: 'flex',
                alignItems: 'center',
                gap: theme.spacing[2],
              }}
            >
              <MapPin
                className='h-4 w-4'
                style={{ color: theme.colors.textSecondary }}
              />
              {cleanAddress(job.location)}
            </p>
          )}
          {payment.kind !== 'pending' && (
            <span className='text-sm font-semibold'>{payment.label}</span>
          )}
        </div>
      </div>

      {/* ═══ ZONE 2: PRIMARY ACTION CARD ═══ */}
      <div id='start-checklist' className='scroll-mt-24' />
      {job.status !== 'cancelled' && (
        <Card
          padding='lg'
          hover={false}
          style={{
            borderLeft: `4px solid ${stageConfig.accentColor}`,
            marginBottom: theme.spacing[6],
            background: `linear-gradient(135deg, ${stageConfig.accentColor}06 0%, transparent 100%)`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: theme.spacing[3],
              marginBottom: theme.spacing[4],
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: theme.borderRadius.full,
                backgroundColor: `${stageConfig.accentColor}15`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {React.createElement(stageConfig.icon, {
                className: 'h-5 w-5',
                style: { color: stageConfig.accentColor },
              })}
            </div>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: theme.typography.fontSize.lg,
                  fontWeight: theme.typography.fontWeight.bold,
                  color: theme.colors.textPrimary,
                }}
              >
                {stageConfig.title}
              </h2>
              <p
                style={{
                  margin: 0,
                  fontSize: theme.typography.fontSize.sm,
                  color: theme.colors.textSecondary,
                  marginTop: theme.spacing[1],
                }}
              >
                {stageConfig.subtitle}
              </p>
            </div>
          </div>

          {/* Stage-specific primary content */}
          {pastVisit && (
            <p className='mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950'>
              Visit window passed. {pastVisit}
            </p>
          )}
          {action?.kind === 'dispute' && (
            <div className='mb-4 space-y-2'>
              <p>{action.detail}</p>
            </div>
          )}
          <div id='payment-status' className='scroll-mt-24'>
            {!showStartChecklist && <p className='text-sm'>{payment.detail}</p>}
            {caseHref && (
              <Link href={caseHref} className='underline'>
                View dispute
              </Link>
            )}
            {paymentHref && (
              <Link href={paymentHref} className='mb-4 block underline'>
                View payment record
              </Link>
            )}
          </div>
          {showStartChecklist && (
            <StartChecklist
              funded={payment.funded}
              beforePhotoCount={existingBeforePhotosCount ?? 0}
              windowPassed={windowPassed && currentStage !== 'awaiting_payment'}
              canUpload={currentStage === 'ready_to_start'}
            />
          )}
          {currentStage === 'contract_pending' && (
            <ContractManagement
              jobId={resolvedParams.id}
              userRole='contractor'
              userId={user.id}
            />
          )}

          {(currentStage === 'ready_to_start' ||
            currentStage === 'in_progress' ||
            currentStage === 'completed') && (
            <div id='before-photos'>
              <JobPhotoUpload
                jobId={resolvedParams.id}
                jobStatus={job.status || 'posted'}
                latitude={job.latitude}
                longitude={job.longitude}
                location={cleanAddress(job.location)}
                existingBeforePhotosCount={existingBeforePhotosCount ?? 0}
              />
            </div>
          )}

          {currentStage === 'contract_preparing' &&
            action?.kind !== 'dispute' && (
              <div
                style={{
                  marginTop: theme.spacing[2],
                  display: 'flex',
                  flexDirection: 'column',
                  gap: theme.spacing[2],
                }}
              >
                <PrepareContractButton
                  jobId={resolvedParams.id}
                  jobTitle={job.title || 'Untitled Job'}
                />
                {messageHref && (
                  <Link href={messageHref} className='block'>
                    <Button
                      variant='outline'
                      fullWidth
                      leftIcon={<MessageCircle className='h-5 w-5' />}
                    >
                      Message Homeowner
                    </Button>
                  </Link>
                )}
              </div>
            )}
          {currentStage === 'awaiting_payment' &&
            payment.kind === 'pending' &&
            messageHref && (
              <Link
                href={messageHref}
                className='block'
                style={{ marginTop: theme.spacing[2] }}
              >
                <Button
                  variant='primary'
                  fullWidth
                  leftIcon={<MessageCircle className='h-5 w-5' />}
                >
                  Message Homeowner
                </Button>
              </Link>
            )}
        </Card>
      )}

      {/* ═══ ZONE 3: HORIZONTAL PROGRESS STEPPER ═══ */}
      <JobProgressStepper steps={steps} />

      {/* ═══ ZONE 4: SUPPORTING CONTENT ═══ */}
      <div
        className='grid grid-cols-1 md:grid-cols-2'
        style={{ gap: theme.spacing[6] }}
      >
        {/* Left Column - Info */}
        <JobInfoSidebar job={job} homeowner={homeowner} />

        {/* Right Column - Stage-filtered Actions */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: theme.spacing[6],
          }}
        >
          {/* Contract summary (collapsed) - only when signed and not the primary action */}
          {currentStage !== 'contract_pending' &&
            (currentStage === 'awaiting_payment' ||
              currentStage === 'ready_to_start') && (
              <Card padding='lg' hover={false}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: theme.spacing[2],
                  }}
                >
                  <h3
                    style={{
                      margin: 0,
                      fontSize: theme.typography.fontSize.base,
                      fontWeight: theme.typography.fontWeight.bold,
                      color: theme.colors.textPrimary,
                    }}
                  >
                    Contract
                  </h3>
                  <span
                    style={{
                      fontSize: theme.typography.fontSize.xs,
                      fontWeight: theme.typography.fontWeight.semibold,
                      color: theme.colors.success,
                      backgroundColor: `${theme.colors.success}10`,
                      padding: `${theme.spacing[1]} ${theme.spacing[3]}`,
                      borderRadius: theme.borderRadius.full,
                    }}
                  >
                    Signed
                  </span>
                </div>
                <ContractManagement
                  jobId={resolvedParams.id}
                  userRole='contractor'
                  userId={user.id}
                />
              </Card>
            )}

          {/* Scheduling - only after contract accepted */}
          <JobVisitHistory jobId={job.id} role='contractor' />

          {(currentStage === 'awaiting_payment' ||
            currentStage === 'waiting_to_start' ||
            currentStage === 'ready_to_start' ||
            currentStage === 'in_progress') && (
            <div>
              <JobScheduling
                jobId={resolvedParams.id}
                userRole='contractor'
                userId={user.id}
                currentSchedule={{
                  scheduled_start_date: job.scheduled_start_date ?? null,
                  scheduled_end_date: job.scheduled_end_date ?? null,
                  scheduled_duration_hours:
                    job.scheduled_duration_hours || null,
                }}
                contractStatus={contractStatus}
              />
            </div>
          )}

          {/* On My Way + Location Sharing - only when work is relevant */}
          {(currentStage === 'ready_to_start' ||
            currentStage === 'in_progress') && (
            <div
              className='grid grid-cols-1 sm:grid-cols-2'
              style={{ gap: theme.spacing[4] }}
            >
              <OnMyWayButton jobId={resolvedParams.id} contractorId={user.id} />
              <LocationSharing
                jobId={resolvedParams.id}
                contractorId={user.id}
              />
            </div>
          )}

          {/* Message Homeowner - always available */}
          {messageHref && (
            <Link href={messageHref} className='block'>
              <Button
                variant='secondary'
                fullWidth
                leftIcon={<MessageCircle className='h-5 w-5' />}
              >
                Message Homeowner
              </Button>
            </Link>
          )}

          {/* AI Building Assessment — visible to contractor too */}
          {(buildingAssessment || jobPhotoUrls.length > 0) && (
            <BuildingAssessmentDisplay
              historical={job.status === 'completed'}
              assessment={
                ((buildingAssessment as Record<string, unknown> | null)
                  ?.assessment_data as Parameters<
                  typeof BuildingAssessmentDisplay
                >[0]['assessment']) ?? null
              }
              jobId={resolvedParams.id}
              photoUrls={jobPhotoUrls}
            />
          )}
        </div>
      </div>
    </div>
  );
}
