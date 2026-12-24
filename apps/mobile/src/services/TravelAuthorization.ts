import * as Location from 'expo-location';
import { mobileApiClient } from '../utils/mobileApiClient';

interface Trip {
  job_id: string;
  status: string;
  contractor_id: string;
  started_at: string;
  job?: { id: string; status: string; contractor_id: string };
}

export const MAX_TRIP_MS = 24 * 60 * 60 * 1000;

// No cached permission or offline grace period. A missing response, revoked
// permission or stale assignment must stop both publishing and the watcher.
export async function requireActiveTravel(
  owner: string,
  jobId: string,
  meetingId: string | null,
  signal: AbortSignal
) {
  const options = { signal, retries: 0, timeout: 8000 };
  if (meetingId) {
    const { appointment } = await mobileApiClient.get<{
      appointment?: {
        id: string;
        contractor_id: string;
        status: string;
        job_id?: string;
      };
    }>(
      '/api/contractor/appointments/' + encodeURIComponent(meetingId),
      options
    );
    if (
      appointment?.id !== meetingId ||
      appointment.contractor_id !== owner ||
      appointment.status !== 'in_progress' ||
      (appointment.job_id ?? '') !== jobId
    )
      throw new Error('This appointment is no longer active.');
  } else {
    const { trips } = await mobileApiClient.get<{ trips?: Trip[] }>(
      '/api/contractor/trips?status=en_route&jobId=' +
        encodeURIComponent(jobId),
      options
    );
    const active = trips?.some((trip) => {
      const age = Date.now() - Date.parse(trip.started_at);
      return (
        trip.contractor_id === owner &&
        trip.job_id === jobId &&
        trip.status === 'en_route' &&
        age >= 0 &&
        age < MAX_TRIP_MS &&
        trip.job?.id === jobId &&
        trip.job.contractor_id === owner &&
        ['assigned', 'in_progress'].includes(trip.job.status)
      );
    });
    if (!active) throw new Error('This trip is no longer active.');
  }
  if ((await Location.getForegroundPermissionsAsync()).status !== 'granted')
    throw new Error('Location permission is required.');
}
