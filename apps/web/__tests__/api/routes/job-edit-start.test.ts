// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handlePatch } from '@/app/api/jobs/[id]/_handlers/patch';

const mocks = vi.hoisted(() => ({ from: vi.fn(), update: vi.fn() }));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: mocks.from },
  createRequestScopedClient: () => null,
}));
vi.mock('@/lib/services/agents/PredictiveAgent', () => ({
  PredictiveAgent: { analyzeJob: vi.fn() },
}));
vi.mock('@/lib/services/agents/JobStatusAgent', () => ({
  JobStatusAgent: { evaluateAutoCancel: vi.fn() },
}));

function edit(status: string, patch: Record<string, unknown>) {
  const query = {
    select: () => query,
    eq: () => query,
    single: async () => ({
      data: { id: 'job', homeowner_id: 'owner', status },
      error: null,
    }),
    update: mocks.update,
  };
  mocks.from.mockReturnValue(query);
  mocks.update.mockReturnValue(query);
  return handlePatch(
    new NextRequest('http://localhost/api/jobs/job', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
    { params: { id: 'job' }, user: { id: 'owner' } }
  );
}

describe('job edits and work clearance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(['assigned', 'disputed'])(
    'cannot start work by editing a %s job',
    async (status) => {
      await expect(
        edit(status, { status: 'in_progress' })
      ).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(mocks.update).not.toHaveBeenCalled();
    }
  );

  it('lets an owner report a dispute on a job in progress', async () => {
    const response = await edit('in_progress', { status: 'disputed' });
    expect(response.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'disputed' })
    );
  });

  it('never writes back a stale status during an unrelated edit', async () => {
    const response = await edit('in_progress', {
      status: 'in_progress',
      archived: true,
    });
    expect(response.status).toBe(200);
    expect(mocks.update.mock.calls[0][0]).not.toHaveProperty('status');
  });
});
