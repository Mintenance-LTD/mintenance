import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  resolve: vi.fn(),
  authorize: vi.fn(),
  actor: { id: 'manager', role: 'homeowner' },
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    rpc: mocks.rpc,
    from: () => ({select: () => ({eq:()=>({maybeSingle:async()=>({
      data:{address:'1 Road',city:'Bristol',postcode:'BS1 5AH',country:'UK',latitude:51.45,longitude:-2.6},
      error:null,
    })})})}),
  },
  createRequestScopedClient: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler:
    (
      _options: unknown,
      handler: (
        request: Request,
        context: { user: typeof mocks.actor; params: { id: string } }
      ) => Promise<Response>
    ) =>
    (request: Request) =>
      handler(request, { user: mocks.actor, params: { id: 'property' } }),
}));
vi.mock('@/lib/services/property-team/PropertyTeamService', () => ({
  PropertyTeamService: { authorize: mocks.authorize },
}));
vi.mock('@/lib/services/geocoding/forward-geocode', () => ({
  resolveAddressCoordinates: mocks.resolve,
}));
import { PUT } from '@/app/api/properties/[id]/route';

describe('property edit response and attachment persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.actor.id = 'manager';
    mocks.actor.role = 'homeowner';
    mocks.authorize.mockResolvedValue({ authorized: true, role: 'manager' });
    mocks.rpc.mockImplementation(async (name: string) => name === 'read_property_entry_secret' ? {
      data: 'synthetic-entry-code', error: null,
    } : {
      data: {
        id: 'property',
        owner_id: 'owner',
        property_name: 'Renamed',
        key_safe_code: null,
      },
      error: null,
    });
  });
  const request = (fields:Record<string,unknown> = {}) =>
    new NextRequest('http://localhost/api/properties/property', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed', ...fields }),
    });

  it('routes a manager edit through the atomic save without returning the entry code', async () => {
    const response = await PUT(request(), {
      params: Promise.resolve({ id: 'property' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: { key_safe_code: null },
    });
    expect(mocks.rpc).toHaveBeenCalledWith(
      'save_property_with_photo_bindings',
      expect.objectContaining({
        p_actor_id: 'manager',
        p_property_id: 'property',
        p_fields: expect.objectContaining({ property_name: 'Renamed' }),
        p_paths: [],
        p_create: false,
      })
    );
    expect(mocks.rpc).not.toHaveBeenCalledWith('read_property_entry_secret', expect.anything());
  });

  it('does not overwrite an existing location on a full-form rename', async () => {
    await PUT(request({address:'1 Road', city:'Bristol', postcode:'BS1 5AH'}), {params: Promise.resolve({id:'property'})});
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(mocks.rpc.mock.calls[0][1].p_fields).not.toHaveProperty('latitude');
  });
  it('forwards a newly chosen pin to the property save', async () => {
    const pin = {latitude:51.4522, longitude:-2.6111};
    mocks.resolve.mockResolvedValueOnce(pin);
    await PUT(request(pin), {params: Promise.resolve({id:'property'})});
    expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({clientLatitude:pin.latitude,clientLongitude:pin.longitude}));
    expect(mocks.rpc.mock.calls[0][1].p_fields).toMatchObject(pin);
  });
  it('clears outdated coordinates if a new address cannot be located', async () => {
    mocks.resolve.mockResolvedValueOnce(null);
    await PUT(request({postcode:'BS1 1AA'}), {params: Promise.resolve({id:'property'})});
    expect(mocks.rpc.mock.calls[0][1].p_fields).toMatchObject({latitude:null, longitude:null});
  });

  it('retains owner access to the entry code', async () => {
    mocks.actor.id = 'owner';
    const response = await PUT(request(), {
      params: Promise.resolve({ id: 'property' }),
    });
    expect(await response.json()).toMatchObject({
      data: { key_safe_code: 'synthetic-entry-code' },
    });
    expect(mocks.rpc).toHaveBeenCalledWith('read_property_entry_secret', {
      p_property_id: 'property', p_actor_id: 'owner', p_job_id: null,
    });
  });

  it('rejects denied edits before invoking the save operation', async () => {
    mocks.authorize.mockResolvedValue({ authorized: false });
    await expect(
      PUT(request(), { params: Promise.resolve({ id: 'property' }) })
    ).rejects.toThrow('permission');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
