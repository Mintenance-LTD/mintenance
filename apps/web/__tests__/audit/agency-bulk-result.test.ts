// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/jobs/bulk/route';

const m = vi.hoisted(() => ({ createJob: vi.fn(), owned: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler:
    (
      _options: unknown,
      handler: (request: NextRequest, context: unknown) => unknown
    ) =>
    (request: NextRequest) =>
      handler(request, { user: { id: 'owner' } }),
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: () => ({ select: () => ({ eq: () => ({ in: m.owned }) }) }),
  },
}));
vi.mock('@/lib/services/job-creation-service', () => ({
  JobCreationService: { getInstance: () => ({ createJob: m.createJob }) },
}));
vi.mock('@/lib/subscription/early-access', () => ({
  getEffectiveHomeownerTier: async () => 'agency',
}));

const propertyIds = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
];
const submit = () =>
  POST(
    new NextRequest('https://example.test/api/jobs/bulk', {
      method: 'POST',
      body: JSON.stringify({ propertyIds, title: 'Boiler inspection' }),
    })
  );
beforeEach(() => {
  m.owned.mockResolvedValue({ data: propertyIds.map((id) => ({ id })) });
  m.createJob.mockRejectedValue(new Error('Please add at least one photo'));
});
it('does not report a successful batch when every job lacks evidence', async () => {
  const res = await submit();
  expect(res.status).toBe(422);
  expect(await res.json()).toMatchObject({
    created: 0,
    failed: 2,
    error: expect.stringMatching(/separate job with photos/),
  });
});
it('reports actual counts when only some properties succeed', async () => {
  m.createJob.mockResolvedValueOnce({ id: 'job-1' });
  const res = await submit();
  expect(res.status).toBe(201);
  expect(await res.json()).toMatchObject({
    created: 1,
    failed: 1,
    results: [{ jobId: 'job-1' }, { error: expect.any(String) }],
  });
});
it('rejects a batch with a property belonging to another account before creating any job', async () => {
  m.owned.mockResolvedValue({ data: [{ id: propertyIds[0] }] });
  await expect(submit()).rejects.toThrow(/do not own/);
  expect(m.createJob).not.toHaveBeenCalled();
});
