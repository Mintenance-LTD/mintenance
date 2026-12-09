import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleGet } from '@/app/api/jobs/[id]/_handlers/get';

const { read, verify, authorize } = vi.hoisted(() => ({
  read: vi.fn(),
  verify: vi.fn(),
  authorize: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { from: read } }));
vi.mock('@/lib/api/job-storage', () => ({
  resignJobStorageUrls: vi.fn(async (paths) => paths),
}));
vi.mock('@/lib/services/property-team/PropertyTeamService', () => ({
  PropertyTeamService: { authorize },
}));
vi.mock('@/lib/services/property-entry-secret', () => ({
  readPropertyEntrySecret: vi.fn(async () => null),
}));
vi.mock('@/lib/services/jobs/marketplace-privacy', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/lib/services/jobs/marketplace-privacy')
  >()),
  isMarketplaceContractor: verify,
}));

const job = {
  id: 'job-a',
  title: 'Synthetic repair',
  status: 'posted',
  homeowner_id: 'owner',
  payer_user_id: 'payer',
  contractor_id: null,
  property_id: 'property',
  postcode: 'SW1A 1AA',
  location: 'Precise address',
  latitude: 51.5147,
  longitude: -0.127913,
  access_info: 'Private note',
  budget: 123,
  show_budget_to_contractors: false,
  created_at: '2026-12-09',
  updated_at: '2026-12-09',
};
let row: Record<string, unknown>;
const request = new NextRequest('https://example.test/api/jobs/job-a');
function open(id: string, role: string) {
  return handleGet(request, { user: { id, role }, params: { id: job.id } });
}

beforeEach(() => {
  row = { ...job };
  verify.mockResolvedValue(false);
  authorize.mockResolvedValue({ authorized: false });
  read.mockImplementation((table) => {
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      order: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => ({ data: null })),
      single: vi.fn(async () => ({ data: table === 'jobs' ? row : null })),
      then: (resolve: (result: { data: never[] }) => void) =>
        resolve({ data: [] }),
    };
    return chain;
  });
});

describe('job API roles shared by the web and native clients', () => {
  it.each([
    ['pending contractor', 'contractor'],
    ['unrelated owner', 'homeowner'],
    ['tenant', 'tenant'],
  ])('denies an unrelated %s', async (id, role) => {
    await expect(open(id, role)).rejects.toThrow('permission');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('returns only the marketplace projection to a verified unassigned contractor', async () => {
    verify.mockResolvedValue(true);
    const { job: preview } = await (await open('bidder', 'contractor')).json();
    expect(preview).toMatchObject({
      latitude: 51.51,
      longitude: -0.13,
      location: 'SW1A',
      postcode: 'SW1A',
      budget: 0,
    });
    expect(preview).not.toHaveProperty('accessInfo');
    expect(preview).not.toHaveProperty('propertyContacts');
    expect(preview).not.toHaveProperty('payer_user_id');
    expect(read).not.toHaveBeenCalledWith('properties');
  });

  it.each([
    ['owner', 'homeowner'],
    ['payer', 'homeowner'],
    ['assigned', 'contractor'],
    ['manager', 'homeowner'],
    ['staff', 'admin'],
  ])('keeps operational data available to %s', async (id, role) => {
    row.contractor_id = 'assigned';
    authorize.mockResolvedValue({ authorized: id === 'manager' });
    const { job: detail } = await (await open(id, role)).json();
    expect(detail).toMatchObject({
      location: 'Precise address',
      accessInfo: 'Private note',
      latitude: 51.5147,
    });
  });
});
