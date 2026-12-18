import { vi, afterEach, beforeEach, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { forwardGeocodeUk } from '@/lib/services/geocoding/forward-geocode';
import { splitJobAddress } from '@/lib/utils/job-address';
import { resolveJobAddressEdit } from '@/app/api/jobs/[id]/_handlers/job-address';
import { POST } from '@/app/api/contractor/add-service-area/route';
const mocks = vi.hoisted(() => ({ insert: vi.fn(), fetch: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: (table: string) => {
      if (table !== 'service_areas')
        throw new Error('Unexpected write to ' + table);
      return { insert: mocks.insert };
    },
  },
}));
const result = { postcode: 'BS1 5AH', latitude: 51.45, longitude: -2.6 };
beforeEach(() => {
  vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
  mocks.insert.mockImplementation((row) => ({
    select: () => ({
      single: async () => ({ data: { ...row, id: 'area', priority_level: 1 } }),
    }),
  }));
  mocks.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ status: 200, result }),
  });
  vi.stubGlobal('fetch', mocks.fetch);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
function add(city: string) {
  return POST(
    new NextRequest('https://example.test/api/contractor/add-service-area', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ city, serviceRadius: 10, country: 'UK' }),
    }),
    { user: { id: 'user' } } as never
  );
}
it('sends only the UK postcode for approximate geocoding', async () => {
  expect(await forwardGeocodeUk('42 Example Road, Bristol, bs15ah')).toEqual({
    latitude: 51.45,
    longitude: -2.6,
  });
  expect(mocks.fetch.mock.calls[0][0]).toBe(
    'https://api.postcodes.io/postcodes/BS1%205AH'
  );
});
it('stores the radius and centre used by the Discover map and returns the saved record', async () => {
  const response = await add('BS1 5AH');
  expect(response.status).toBe(201);
  expect(mocks.insert).toHaveBeenCalledWith(
    expect.objectContaining({
      contractor_id: 'user',
      area_name: 'BS1 5AH',
      center_latitude: 51.45,
      center_longitude: -2.6,
      radius_km: 10,
      is_active: true,
    })
  );
  expect(await response.json()).toMatchObject({
    latitude: 51.45,
    longitude: -2.6,
    serviceRadius: 10,
    isActive: true,
  });
});
it('refuses unknown locations instead of silently assigning London', async () => {
  await expect(add('Not London')).rejects.toThrow(/locate/);
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(mocks.insert).not.toHaveBeenCalled();
});
it.each([{ postcode: 'BS1 4ST' }, { latitude: 0 }, { longitude: null }])(
  'discards mismatched or unusable results %o',
  async (extra) => {
    mocks.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ status: 200, result: { ...result, ...extra } }),
    });
    expect(await forwardGeocodeUk('BS1 5AH')).toBeNull();
  }
);

const existing = {
  location: 'Flat 3, 1 Road, Bristol, BS1 1AA',
  city: 'Bristol',
  postcode: 'BS1 1AA',
};
it('resolves edited postcodes directly and preserves the rest of a legacy address', async () => {
  expect(
    await resolveJobAddressEdit(existing, { postcode: 'BS1 5AH' })
  ).toEqual({
    location: 'Flat 3, 1 Road, Bristol, BS1 5AH',
    coordinates: { latitude: 51.45, longitude: -2.6 },
  });
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(mocks.fetch.mock.calls[0][0]).toBe(
    'https://api.postcodes.io/postcodes/BS1%205AH'
  );
});
it('leaves pins untouched for unchanged addresses, and drops stale coordinates after a move', async () => {
  expect(
    await resolveJobAddressEdit(existing, {
      ...existing,
      location: 'Flat 3, 1 Road',
    })
  ).toBeNull();
  expect(await resolveJobAddressEdit(existing, {})).toBeNull();
  expect(mocks.fetch).not.toHaveBeenCalled();
  mocks.fetch.mockRejectedValue(new Error('provider unavailable'));
  expect(
    await resolveJobAddressEdit(existing, { postcode: 'BS1 5AH' })
  ).toMatchObject({ coordinates: null });
});

it('opens historic flat addresses without moving the street into the town field', () => {
  expect(splitJobAddress({ location: existing.location })).toEqual({
    address: 'Flat 3, 1 Road',
    city: 'Bristol',
    postcode: 'BS1 1AA',
  });
  expect(
    splitJobAddress({ ...existing, location: 'Flat 3, 1 Road, The Quay' })
      .address
  ).toBe('Flat 3, 1 Road, The Quay');
});
