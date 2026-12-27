import { setOutboxAccount } from '../offline/outboxSession';
/**
 * JobContextLocationService — foreground GPS tracking for contractor live
 * "I'm on my way" (Audit P1.5 test-coverage gap, 2026-05-10).
 *
 * Pins the behaviours the audit comments call out:
 *   - permission gate (throws when foreground permission denied),
 *   - the audit-36 select-then-update-or-insert write (no upsert, because
 *     contractor_locations only has a PARTIAL unique index),
 *   - the audit-67 arrival semantics (markArrived keeps is_active=true so
 *     the homeowner card stays "Arrived"; a later stop must NOT flip it),
 *   - the audit-50 refcounted registry (one shared service per
 *     contractor/job; stop only fires when the last holder releases).
 */

import {
  JobContextLocationService,
  ContractorLocationContext,
  acquireJobTrackingService,
  releaseJobTrackingService,
} from '../JobContextLocationService';

const mockRequestForeground = jest.fn();
const mockGetCurrentPosition = jest.fn();
const mockWatchPosition = jest.fn();
jest.mock('expo-location', () => ({
  __esModule: true,
  requestForegroundPermissionsAsync: (...a: unknown[]) =>
    mockRequestForeground(...a),
  getForegroundPermissionsAsync: () => mockRequestForeground(),
  getCurrentPositionAsync: (...a: unknown[]) => mockGetCurrentPosition(...a),
  watchPositionAsync: (...a: unknown[]) => mockWatchPosition(...a),
  Accuracy: { Balanced: 3, Low: 1 },
}));

const mockBgStart = jest.fn();
const mockBgStop = jest.fn();
jest.mock('../BackgroundLocationTask', () => ({
  __esModule: true,
  BackgroundLocationTask: {
    start: (...a: unknown[]) => mockBgStart(...a),
    stop: (...a: unknown[]) => mockBgStop(...a),
  },
}));

const mockApiPost = jest.fn();
const mockApiGet = jest.fn();
const mockApiPatch = jest.fn();
jest.mock('../../utils/mobileApiClient', () => ({
  __esModule: true,
  mobileApiClient: {
    post: (...a: unknown[]) => mockApiPost(...a),
    get: (...a: unknown[]) => mockApiGet(...a),
    patch: (...a: unknown[]) => mockApiPatch(...a),
  },
}));

jest.mock('../../utils/geohash', () => ({
  __esModule: true,
  encodeGeohash: () => 'gcpvj0u',
}));

// Controllable supabase mock (the shared manual mock lacks maybeSingle).
const mockMaybeSingle = jest.fn();
const mockInsert = jest.fn();
// update().eq() and update().eq().eq() must both be awaitable; eq returns a
// self-referential thenable that resolves to { error: null }.
const mockUpdateEq = jest.fn(function eq() {
  return {
    eq: mockUpdateEq,
    then: (resolve: (v: { error: null }) => unknown) =>
      resolve({ error: null }),
  };
});
const mockUpdate = jest.fn(() => ({ eq: mockUpdateEq }));
jest.mock('../../config/supabase', () => {
  const selectChain = {
    eq: jest.fn(function eq() {
      return selectChain;
    }),
    maybeSingle: (...a: unknown[]) => mockMaybeSingle(...a),
  };
  return {
    __esModule: true,
    supabase: {
      from: jest.fn(() => ({
        select: jest.fn(() => selectChain),
        update: (...a: unknown[]) => mockUpdate(...a),
        insert: (...a: unknown[]) => mockInsert(...a),
      })),
    },
  };
});

const destination = { latitude: 51.5, longitude: -0.12 };

function sampleLocation() {
  return {
    coords: {
      latitude: 51.51,
      longitude: -0.13,
      accuracy: 5,
      heading: 90,
      speed: 8,
    },
    timestamp: Date.now(),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  setOutboxAccount('c-1', true);
  mockRequestForeground.mockResolvedValue({ status: 'granted' });
  mockGetCurrentPosition.mockResolvedValue(sampleLocation());
  mockWatchPosition.mockResolvedValue({ remove: jest.fn() });
  mockBgStart.mockResolvedValue(true);
  mockBgStop.mockResolvedValue(undefined);
  mockApiPost.mockResolvedValue({ success: true });
  mockApiGet.mockResolvedValue({
    trips: [
      {
        id: 'trip-1',
        contractor_id: 'c-1',
        job_id: 'job-1',
        status: 'en_route',
        started_at: new Date().toISOString(),
        job: { id: 'job-1', status: 'assigned', contractor_id: 'c-1' },
      },
    ],
  });
  mockApiPatch.mockResolvedValue({ success: true });
  mockMaybeSingle.mockResolvedValue({ data: null });
  mockInsert.mockResolvedValue({ error: null });
});

describe('startJobTracking', () => {
  it('wakes the ETA worker once per threshold and never forwards raw coordinates', async () => {
    const svc = new JobContextLocationService();
    await svc.startJobTracking('c-1', 'job-1', null, destination, undefined, {
      skipShareNotify: true,
    });
    const update = mockWatchPosition.mock.calls[0][1];
    const near = sampleLocation();
    near.coords.latitude = destination.latitude + 0.003;
    near.coords.longitude = destination.longitude;
    await update(sampleLocation());
    await update(near);
    await update(near);
    await update(sampleLocation());
    expect(mockApiPost).toHaveBeenCalledTimes(2);
    for (const [path, body, options] of mockApiPost.mock.calls) {
      expect(path).toBe('/api/contractor/trips/eta');
      expect(body).toEqual({ jobId: 'job-1' });
      expect(options.expectedUserId).toBe('c-1');
    }
    await svc.stopJobTracking();
  });

  it('never promotes stale GPS into a fresh ETA or a recent map pin', async () => {
    const svc = new JobContextLocationService();
    const old = { ...sampleLocation(), timestamp: Date.now() - 180000 };
    mockGetCurrentPosition.mockResolvedValueOnce(old);
    await svc.startJobTracking('c-1', 'job-1', null, destination, undefined, {
      skipShareNotify: true,
    });
    expect(mockApiPost).not.toHaveBeenCalled();
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        location_timestamp: new Date(old.timestamp).toISOString(),
      })
    );
    await svc.stopJobTracking();
  });
  it('throws and does not start the watcher when permission is denied', async () => {
    mockRequestForeground.mockResolvedValueOnce({ status: 'denied' });
    const svc = new JobContextLocationService();
    await expect(
      svc.startJobTracking('c-1', 'job-1', null, destination)
    ).rejects.toThrow('Location permission not granted');
    expect(mockWatchPosition).not.toHaveBeenCalled();
  });

  it('notifies, inserts a new row, keeps tracking foreground only, and reports tracking', async () => {
    const svc = new JobContextLocationService();
    await svc.startJobTracking('c-1', 'job-1', null, destination);

    expect(mockApiPost).toHaveBeenCalledWith(
      '/api/jobs/job-1/enable-location-sharing',
      { enabled: true },
      { expectedUserId: 'c-1' }
    );
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockBgStart).not.toHaveBeenCalled();

    const status = svc.getTrackingStatus();
    expect(status.isTracking).toBe(true);
    expect(status.context).toBe(ContractorLocationContext.TRAVELING_TO_JOB);
    expect(status.jobId).toBe('job-1');
  });

  it('updates the existing active row instead of inserting', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'loc-7' } });
    const svc = new JobContextLocationService();
    await svc.startJobTracking('c-1', 'job-1', null, destination);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'loc-7');
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('continues tracking even when the notify endpoint fails', async () => {
    mockApiPost.mockRejectedValueOnce(new Error('502'));
    const svc = new JobContextLocationService();
    await svc.startJobTracking('c-1', 'job-1', null, destination);
    expect(mockWatchPosition).toHaveBeenCalledTimes(1);
    expect(svc.getTrackingStatus().isTracking).toBe(true);
  });
});

describe('markArrived', () => {
  it('flips to ON_JOB and closes an en_route trip', async () => {
    const svc = new JobContextLocationService();
    await svc.startJobTracking('c-1', 'job-1', null, destination);

    await svc.markArrived('job-1', null);

    expect(svc.getTrackingStatus().context).toBe(
      ContractorLocationContext.ON_JOB
    );
    expect(mockApiPatch).toHaveBeenCalledWith('/api/contractor/trips/trip-1', {
      status: 'arrived',
    });
  });
});

describe('stopJobTracking', () => {
  it('marks the row inactive when the contractor never arrived', async () => {
    const svc = new JobContextLocationService();
    await svc.startJobTracking('c-1', 'job-1', null, destination);
    jest.clearAllMocks();

    await svc.stopJobTracking();

    expect(mockUpdate).toHaveBeenCalledWith({ is_active: false });
    expect(mockBgStop).toHaveBeenCalled();
  });

  it('preserves is_active after arrival so the homeowner card stays "Arrived"', async () => {
    const svc = new JobContextLocationService();
    await svc.startJobTracking('c-1', 'job-1', null, destination);
    await svc.markArrived('job-1', null);
    jest.clearAllMocks();

    await svc.stopJobTracking();

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockBgStop).toHaveBeenCalled();
  });
});

describe('refcounted registry', () => {
  it('hands out one shared service per (contractor, job) and stops only on last release', async () => {
    const a = acquireJobTrackingService('c-1', 'job-1');
    const b = acquireJobTrackingService('c-1', 'job-1');
    expect(a).toBe(b);

    await releaseJobTrackingService('c-1', 'job-1');
    expect(mockBgStop).not.toHaveBeenCalled();

    await releaseJobTrackingService('c-1', 'job-1');
    expect(mockBgStop).toHaveBeenCalledTimes(1);
  });

  it('is a no-op when releasing an unknown key', async () => {
    await expect(
      releaseJobTrackingService('nobody', 'nope')
    ).resolves.toBeUndefined();
    expect(mockBgStop).not.toHaveBeenCalled();
  });
});

afterEach(async () => {
  setOutboxAccount(null);
  await Promise.resolve();
});
it.each(['revoked', 'cancelled', 'offline', 'logout'])(
  'stops on %s and ignores late coordinates',
  async (reason) => {
    const svc = new JobContextLocationService();
    const removed = jest.fn();
    const stopped = jest.fn();
    mockWatchPosition.mockResolvedValueOnce({ remove: removed });
    await svc.startJobTracking('c-1', 'job-1', null, destination, undefined, {
      onStopped: stopped,
    });
    const notify = mockWatchPosition.mock.calls[0][1];
    if (reason === 'revoked')
      mockRequestForeground.mockResolvedValue({ status: 'denied' });
    if (reason === 'cancelled') mockApiGet.mockResolvedValue({ trips: [] });
    if (reason === 'offline')
      mockApiGet.mockRejectedValue(new Error('offline'));
    if (reason === 'logout') setOutboxAccount(null);
    await notify(sampleLocation());
    await notify(sampleLocation());
    expect(removed).toHaveBeenCalledTimes(1);
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(svc.getTrackingStatus().isTracking).toBe(false);
  }
);
it('removes a watcher which resolves after Stop', async () => {
  const svc = new JobContextLocationService();
  let finish!: (watcher: { remove: () => void }) => void;
  const waiting = new Promise<void>((resolve) =>
    mockWatchPosition.mockImplementationOnce(
      () =>
        new Promise((done) => {
          finish = done;
          resolve();
        })
    )
  );
  const start = svc.startJobTracking('c-1', 'job-1', null, destination);
  await waiting;
  await svc.stopJobTracking();
  const remove = jest.fn();
  finish({ remove });
  await start;
  expect(remove).toHaveBeenCalledTimes(1);
  expect(svc.getTrackingStatus().isTracking).toBe(false);
});
