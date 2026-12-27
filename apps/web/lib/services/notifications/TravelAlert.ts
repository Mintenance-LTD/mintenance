import { createHash } from 'node:crypto';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { NotificationService } from './NotificationService';
import type { QueuedNotificationRow } from './NotificationQueueRetry';

const MAX_FIX_AGE = 90_000;
type Milestone = 10 | 3;

// A durable queue key for each milestone, even after app restarts or two
// contractor devices reporting the same trip at once.
function milestoneId(tripId: string, threshold: Milestone) {
  const hex = createHash('sha256')
    .update(`contractor_eta/${tripId}/${threshold}`)
    .digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function currentEstimate(contractorId: string, jobId: string) {
  const { data: trip, error } = await serverSupabase
    .from('contractor_trips')
    .select(
      'id, started_at, job:jobs!job_id(homeowner_id, contractor_id, status, archived_at, deleted_at)'
    )
    .eq('contractor_id', contractorId)
    .eq('job_id', jobId)
    .eq('status', 'en_route')
    .maybeSingle();
  if (error) throw error;
  const relation = trip?.job;
  const job = Array.isArray(relation)
    ? relation.length === 1
      ? relation[0]
      : null
    : relation;
  if (
    !trip ||
    !job?.homeowner_id ||
    job.archived_at ||
    job.deleted_at ||
    job.contractor_id !== contractorId ||
    !['assigned', 'in_progress'].includes(job.status)
  )
    return null;
  const started = Date.parse(trip.started_at);
  const now = Date.now();
  if (
    !Number.isFinite(started) ||
    started > now ||
    now - started >= 4 * 60 * 60_000
  )
    return null;
  const { data: fix, error: fixError } = await serverSupabase
    .from('contractor_locations')
    .select('location_timestamp, eta_minutes, meeting_id')
    .eq('contractor_id', contractorId)
    .eq('job_id', jobId)
    .eq('is_active', true)
    .eq('is_sharing_location', true)
    .eq('context', 'traveling')
    .maybeSingle();
  if (fixError) throw fixError;
  if (!fix || fix.meeting_id) return null;
  const timestamp = Date.parse(fix.location_timestamp);
  const minutes = fix.eta_minutes;
  if (
    !Number.isFinite(timestamp) ||
    timestamp < started ||
    timestamp > now + 5_000 ||
    now - timestamp >= MAX_FIX_AGE ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 10
  )
    return null;
  const threshold: Milestone = minutes <= 3 ? 3 : 10;
  if (threshold === 10) {
    // A speed change must never produce a ten-minute alert after a three.
    const { data: closer, error: lookupError } = await serverSupabase
      .from('notification_queue')
      .select('id')
      .eq('id', milestoneId(trip.id, 3))
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (closer) return null;
  }
  return {
    id: milestoneId(trip.id, threshold),
    userId: job.homeowner_id,
    type: 'contractor_eta',
    title: 'Contractor approaching',
    message: `Estimated arrival in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    actionUrl: `/jobs/${jobId}`,
    scheduledFor: new Date(),
    metadata: {
      tripId: trip.id,
      jobId,
      contractorId,
      etaMinutes: minutes,
      expiresAt: timestamp + MAX_FIX_AGE,
    },
  };
}

export async function scheduleTravelAlert(contractorId: string, jobId: string) {
  const estimate = await currentEstimate(contractorId, jobId);
  if (!estimate) return;
  await NotificationService.enqueueScheduled(estimate);
  return estimate.id;
}

export async function shouldDeliverTravelAlert(row: QueuedNotificationRow) {
  if (
    row.notification_type === 'contractor_en_route' ||
    row.notification_type === 'contractor_arrived'
  ) {
    const { tripId, contractorId } = row.metadata ?? {};
    if (typeof tripId !== 'string' || typeof contractorId !== 'string')
      return false;
    const departing = row.notification_type === 'contractor_en_route';
    const { data: trip, error } = await serverSupabase
      .from('contractor_trips')
      .select('started_at, arrived_at')
      .eq('id', tripId)
      .eq('contractor_id', contractorId)
      .eq('status', departing ? 'en_route' : 'arrived')
      .maybeSingle();
    if (error) throw error;
    if (!trip) return false;
    const age =
      Date.now() - Date.parse(departing ? trip.started_at : trip.arrived_at);
    return age >= 0 && age < 15 * 60_000;
  }
  if (row.notification_type !== 'contractor_eta') return true;
  const { contractorId, jobId, expiresAt } = row.metadata ?? {};
  if (
    typeof contractorId !== 'string' ||
    typeof jobId !== 'string' ||
    typeof expiresAt !== 'number' ||
    expiresAt <= Date.now()
  )
    return false;
  // Recheck on retries and after any quiet-hours deferral. No alerts for
  // closed, reassigned, stale, unshared or superseded journeys.
  const estimate = await currentEstimate(contractorId, jobId);
  return estimate?.id === row.id && estimate.userId === row.user_id;
}
