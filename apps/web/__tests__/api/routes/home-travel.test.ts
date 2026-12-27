import { describe, expect, it } from 'vitest';
import { currentJourney, TRIP_LIFETIME } from '@/app/api/jobs/travel/journey';

const now = Date.parse('2026-01-02T12:00:00Z');
const iso = (delta: number) => new Date(now + delta).toISOString();
const fix = {
  contractor_id: 'pro',
  job_id: 'job',
  location_timestamp: iso(-5000),
  context: 'traveling',
  is_active: true,
  is_sharing_location: true,
  meeting_id: null,
  latitude: '51.51',
  longitude: -0.07,
  eta_minutes: 3,
};
const job = {
  id: 'job',
  contractor_id: 'pro',
  homeowner_id: 'viewer',
  status: 'assigned',
  title: 'Paint',
  latitude: 51.49,
  longitude: '-0.09',
  archived_at: null,
  deleted_at: null,
  fixes: [fix],
};
const trip = {
  contractor_id: 'pro',
  job_id: 'job',
  status: 'en_route',
  started_at: iso(-60_000),
  job,
};
const status = { jobId: 'job', title: 'Paint', position: null };
const load = (overrides = {}) =>
  currentJourney([{ ...trip, ...overrides }], 'viewer', now);

describe('dashboard trip privacy', () => {
  it('only returns the active job and a fresh shared position', () => {
    expect(load()).toEqual({
      ...status,
      position: {
        contractor: { latitude: 51.51, longitude: -0.07 },
        destination: { latitude: 51.49, longitude: -0.09 },
        etaMinutes: 3,
        expiresAt: now + 85_000,
      },
    });
  });
  it.each([
    { status: 'arrived' },
    { contractor_id: 'old' },
    { job_id: 'previous' },
    { started_at: iso(-TRIP_LIFETIME) },
    { started_at: iso(1000) },
    { job: { ...job, homeowner_id: 'other' } },
    { job: { ...job, status: 'completed' } },
    { job: { ...job, deleted_at: iso(-100) } },
    { job: { ...job, archived_at: iso(-100) } },
  ])('ignores inactive or unrelated trips %#', (overrides) => {
    expect(load(overrides)).toBeNull();
  });
  it.each([
    { contractor_id: 'other' },
    { job_id: 'old' },
    { is_active: false },
    { is_sharing_location: false },
    { context: 'available' },
    { meeting_id: 'meeting' },
    { location_timestamp: iso(-60_001) },
    { location_timestamp: iso(6000) },
    { latitude: null },
    { latitude: '' },
    { longitude: 181 },
  ])('retains the announcement without exposing a location %#', (overrides) => {
    expect(
      load({ job: { ...job, fixes: [{ ...fix, ...overrides }] } })
    ).toEqual(status);
  });
  it('expires data even on a trip that is still open', () => {
    expect(
      load({
        started_at: iso(-100_000),
        job: {
          ...job,
          fixes: [{ ...fix, location_timestamp: iso(-90_000) }],
        },
      })
    ).toEqual(status);
    expect(load({ job: { ...job, latitude: null } })).toEqual(status);
    expect(load({ job: { ...job, fixes: [] } })).toEqual(status);
  });
});
