import type { HomeJourney, JourneyPoint } from '@mintenance/api-contracts';

export const TRIP_LIFETIME = 4 * 60 * 60 * 1000;

type Row = Record<string, unknown>;
function row(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function coordinate(raw: unknown, limit: number) {
  if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim()))
    return null;
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

function point(source: Row): JourneyPoint | null {
  const latitude = coordinate(source.latitude, 90);
  const longitude = coordinate(source.longitude, 180);
  if (latitude === null || longitude === null || (!latitude && !longitude))
    return null;
  return { latitude, longitude };
}

// The join retrieves trips in newest-first order. Never fall back to a
// contractor's general availability pin or their location from another job.
export function currentJourney(
  rows: unknown[],
  owner: string,
  now: number
): HomeJourney | null {
  for (const trip of rows) {
    if (!row(trip) || !row(trip.job)) continue;
    const job = trip.job;
    const start = Date.parse(String(trip.started_at));
    if (
      !owner ||
      job.homeowner_id !== owner ||
      !job.contractor_id ||
      trip.contractor_id !== job.contractor_id ||
      typeof job.id !== 'string' ||
      trip.job_id !== job.id ||
      trip.status !== 'en_route' ||
      (job.status !== 'assigned' && job.status !== 'in_progress') ||
      job.archived_at !== null ||
      job.deleted_at !== null ||
      !Number.isFinite(start) ||
      start > now ||
      now - start >= TRIP_LIFETIME
    )
      continue;

    const journey: HomeJourney = {
      jobId: job.id,
      title:
        typeof job.title === 'string' && job.title.trim()
          ? job.title
          : 'Your job',
      position: null,
    };
    const destination = point(job);
    if (!destination || !Array.isArray(job.fixes)) return journey;
    for (const fix of job.fixes) {
      if (
        !row(fix) ||
        fix.contractor_id !== job.contractor_id ||
        fix.job_id !== job.id ||
        fix.is_active !== true ||
        fix.is_sharing_location !== true ||
        fix.context !== 'traveling' ||
        fix.meeting_id !== null
      )
        continue;
      const time = Date.parse(String(fix.location_timestamp));
      const contractor = point(fix);
      if (
        !contractor ||
        !Number.isFinite(time) ||
        time < start ||
        time > now + 5_000 ||
        now - time >= 90_000
      )
        continue;
      const minutes = fix.eta_minutes;
      journey.position = {
        contractor,
        destination,
        etaMinutes:
          typeof minutes === 'number' &&
          Number.isInteger(minutes) &&
          minutes > 0 &&
          minutes <= 240
            ? minutes
            : null,
        expiresAt: Math.min(time + 90_000, start + TRIP_LIFETIME),
      };
      break;
    }
    return journey;
  }
  return null;
}
