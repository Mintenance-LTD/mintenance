import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST as compare } from '../bid-acceptance/route';
import { POST as decide } from '../decision/route';
const { from, readBids, processJobLifecycle } = vi.hoisted(() => ({
  from: vi.fn(),
  readBids: vi.fn(),
  processJobLifecycle: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, fn: unknown) => fn,
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { from } }));
vi.mock('@/lib/services/agents/read-bids', () => ({ readBids }));
vi.mock('@/lib/services/agents/AgentOrchestrator', () => ({
  AgentOrchestrator: { processJobLifecycle },
}));
vi.mock('@/lib/services/agents/PricingAgent', () => ({ PricingAgent: {} }));
const owner = { user: { id: 'owner', role: 'homeowner' } };
const context = { userId: 'owner', jobId: 'job' };
const request = (data: object) =>
  new Request('https://example.test', {
    method: 'POST',
    body: JSON.stringify(data),
  });
beforeEach(() => {
  vi.clearAllMocks();
  from.mockImplementation((table: string) => {
    const fetch = async () => ({
      data:
        table === 'jobs'
          ? { homeowner_id: 'owner', contractor_id: 'assigned' }
          : { enable_automation: true },
    });
    return {
      select: () => ({ eq: () => ({ single: fetch, maybeSingle: fetch }) }),
    };
  });
});
describe('read-only agent routes', () => {
  it('rejects auto-acceptance and non-owner access before reading any bid', async () => {
    expect(
      (await compare(request({ action: 'auto-accept', context }), owner)).status
    ).toBe(409);
    expect(
      (
        await compare(request({ action: 'evaluate', context }), {
          user: { id: 'other' },
        })
      ).status
    ).toBe(403);
    expect(readBids).not.toHaveBeenCalled();
  });
  it('uses job records instead of the amount supplied by the caller', async () => {
    readBids.mockResolvedValueOnce({ totalBids: 1 });
    const res = await compare(
      request({
        action: 'recommend',
        context: { ...context, bidAmount: 1, thresholds: { maxPrice: 200 } },
      }),
      owner
    );
    expect(res.status).toBe(200);
    expect(readBids).toHaveBeenCalledWith('job', { maxPrice: 200 });
  });
  it('does not substitute a generic success for an unavailable operation', async () => {
    expect(
      (
        await decide(
          request({ agentName: 'EscrowReleaseAgent', context }),
          owner
        )
      ).status
    ).toBe(409);
    expect(processJobLifecycle).not.toHaveBeenCalled();
    processJobLifecycle.mockResolvedValueOnce([]);
    expect(
      (await decide(request({ agentName: 'PredictiveAgent', context }), owner))
        .status
    ).toBe(422);
    expect(processJobLifecycle).toHaveBeenCalledWith(
      'job',
      context,
      'PredictiveAgent'
    );
  });
  it('only returns the requested suggestion without private metadata', async () => {
    processJobLifecycle.mockResolvedValueOnce([
      {
        success: true,
        metadata: { suggestions: ['slot'], internal: 'private' },
      },
    ]);
    const res = await decide(
      request({ agentName: 'SchedulingAgent', context }),
      owner
    );
    expect((await res.json()).decision).toEqual([{ suggestions: ['slot'] }]);
  });
});
