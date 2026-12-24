import { beforeEach, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), admin: vi.fn() }));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: db }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (options: unknown, fn: unknown) => {
    db.admin(options);
    return fn;
  },
}));
import { GET, POST } from '@/app/api/safety/route';
import { POST as moderate } from '@/app/api/admin/support/[id]/safety/route';
import { POST as classify } from '@/app/api/admin/support/[id]/cancellation/route';
import { directContactAllowed } from '@/lib/services/support/contact-safety';
const actor = '10000000-0000-4000-8000-000000000001';
const id = '10000000-0000-4000-8000-000000000002';
const peer = '10000000-0000-4000-8000-000000000003';
const context = { user: { id: actor }, params: { id } } as never;
const req = (data: unknown) =>
  new Request('https://example.test/api/safety', {
    method: 'POST',
    body: JSON.stringify(data),
  }) as never;
const report = {
  action: 'report',
  kind: 'message',
  reason: 'harassment',
  subjectId: id,
  details: 'Repeated threats',
};
beforeEach(() => {
  db.rpc.mockReset().mockResolvedValue({ data: id, error: null });
});
it('never accepts actor, evidence or a reported author from the client', async () => {
  await expect(
    POST(req({ ...report, actor, author: peer, evidence: 'forged' }), context)
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(db.rpc).not.toHaveBeenCalled();
});
it('uses the authenticated reporter and the stored message', async () => {
  const result = await POST(req(report), context);
  expect(await result.json()).toEqual({ ticketId: id });
  expect(db.rpc).toHaveBeenCalledWith('report_safety_content', {
    p_actor: actor,
    p_kind: 'message',
    p_subject: id,
    p_reason: 'harassment',
    p_details: 'Repeated threats',
  });
});
it.each(['fake', 'incentive'])('accepts %s review concerns', async (reason) => {
  await POST(req({ ...report, kind: 'review', reason }), context);
  expect(db.rpc).toHaveBeenCalledWith(
    'report_safety_content',
    expect.objectContaining({ p_kind: 'review', p_reason: reason })
  );
});
it('binds a block to the current participant', async () => {
  await POST(
    req({ action: 'block', jobId: id, peerId: peer, blocked: true }),
    context
  );
  expect(db.rpc).toHaveBeenCalledWith('set_contact_block', {
    p_actor: actor,
    p_peer: peer,
    p_job: id,
    p_block: true,
  });
});
it('does not return details of private messages', async () => {
  db.rpc.mockResolvedValue({ error: { code: '42501' } });
  await expect(POST(req(report), context)).rejects.toMatchObject({
    statusCode: 404,
  });
});
it('projects the appeal entitlement without exposing reporter or internal notes', async () => {
  const q = {
    select: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi
      .fn()
      .mockResolvedValue({
        data: [
          {
            id,
            kind: 'message',
            reporter_id: peer,
            author_id: actor,
            decision: 'removed',
            decided_at: '2026-12-23',
            evidence: 'private',
          },
        ],
      }),
  };
  db.from.mockReturnValue(q);
  const response = await GET(
    new Request('https://example.test/api/safety') as never,
    context
  );
  expect(await response.json()).toEqual({
    reports: [
      {
        id,
        kind: 'message',
        decision: 'removed',
        canAppeal: true,
        appeal: null,
        date: '2026-12-23',
      },
    ],
  });
  expect(q.or).toHaveBeenCalledWith(
    `reporter_id.eq.${actor},and(author_id.eq.${actor},decision.eq.removed)`
  );
});
it('requires a reason and current case revision for both sensitive decisions', async () => {
  await expect(
    moderate(req({ action: 'removed', reason: 'ok', revision: 1 }), context)
  ).rejects.toMatchObject({ statusCode: 400 });
  await classify(
    req({
      decision: 'stop',
      reason: 'Reviewed the signed agreement',
      revision: 3,
    }),
    context
  );
  expect(db.rpc).toHaveBeenCalledWith(
    'classify_cancellation',
    expect.objectContaining({
      p_admin: actor,
      p_revision: 3,
      p_decision: 'stop',
    })
  );
  await moderate(
    req({
      action: 'retained',
      reason: 'Reviewed supplied evidence',
      revision: 4,
    }),
    context
  );
  expect(db.rpc).toHaveBeenCalledWith(
    'moderate_safety_report',
    expect.objectContaining({
      p_admin: actor,
      p_revision: 4,
      p_action: 'retained',
    })
  );
});
it('refuses stale decisions', async () => {
  db.rpc.mockResolvedValue({ error: { code: '23514' } });
  await expect(
    moderate(
      req({
        action: 'removed',
        reason: 'Reviewed supplied evidence',
        revision: 2,
      }),
      context
    )
  ).rejects.toMatchObject({ statusCode: 409 });
});
it.each([{ data: true }, { data: null, error: {} }, { data: null }])(
  'suppresses direct contact when blocked or unverifiable %j',
  async (result) => {
    db.rpc.mockResolvedValue(result);
    expect(
      await directContactAllowed('message_received', { senderId: actor }, peer)
    ).toBe(false);
    expect(await directContactAllowed('message_received', {}, peer)).toBe(
      false
    );
    expect(
      await directContactAllowed('payment_received', { senderId: actor }, peer)
    ).toBe(true);
  }
);
it('delivers verified messages', async () => {
  db.rpc.mockResolvedValue({ data: false });
  expect(
    await directContactAllowed('message_received', { senderId: actor }, peer)
  ).toBe(true);
});
