'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCSRF } from '@/lib/hooks/useCSRF';
import { MfaStepUpDialog } from '@/components/auth/MfaStepUpDialog';
import { SafetyReview } from './SafetyReview';
type Ticket = {
  id: string;
  subject: string;
  message: string;
  status: string;
  priority: string;
  category: string;
  guest_email: string | null;
  assigned_to: string | null;
  response_due_at: string;
  escalated_at: string | null;
  revision: number;
  cancellation_contract_id?: string | null;
  cancellation_decision?: 'stop' | 'reviewed_settlement' | null;
};
type Operator = {
  admin_id: string;
  available: boolean;
  capacity: number;
  can_broadcast: boolean;
  can_manage_team: boolean;
  name?: string;
};
type Reply = {
  id: string;
  body: string;
  internal: boolean;
  created_at: string;
  author_id: string | null;
  author_label: string;
};
type Inbox = {
  tickets: Ticket[];
  operators: Operator[];
  currentAdminId: string;
};
export function AdminSupportInbox({
  initialCaseId,
}: { initialCaseId?: string } = {}) {
  const { csrfToken } = useCSRF();
  const [data, setData] = useState<Inbox | null>(null);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [mfa, setMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState(false);
  const [closed, setClosed] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const api = useCallback(
    async <T,>(path: string, method = 'GET', payload?: unknown): Promise<T> => {
      const r = await fetch(path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken || '',
        },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
      const d = await r.json();
      if (d.requiresStepUp) {
        setMfa(true);
        throw new Error('Verify MFA, then retry the action.');
      }
      if (!r.ok)
        throw new Error(d.error?.message || d.error || 'Request failed');
      return d;
    },
    [csrfToken]
  );
  const load = useCallback(async () => {
    setData(
      await api<Inbox>(
        `/api/admin/support?mine=${mine ? '1' : '0'}&closed=${closed ? '1' : '0'}`
      )
    );
  }, [api, mine, closed]);
  useEffect(() => {
    void load().catch((e) => setNotice(e.message));
  }, [load]);
  const open = useCallback(
    async (id: string, resetDrafts = true) => {
      const d = await api<{ ticket: Ticket; messages: Reply[] }>(
        `/api/admin/support/${id}`
      );
      setTicket(d.ticket);
      setReplies(d.messages);
      if (resetDrafts) {
        setBody('');
        setReason('');
        setRequestId(crypto.randomUUID());
      }
    },
    [api]
  );
  const openedInitialCase = useRef<string | null>(null);
  useEffect(() => {
    if (!initialCaseId || openedInitialCase.current === initialCaseId) return;
    openedInitialCase.current = initialCaseId;
    void open(initialCaseId).catch((error: Error) => setNotice(error.message));
  }, [initialCaseId, open]);
  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await work();
      await load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  }
  const current = data?.operators.find(
    (o) => o.admin_id === data.currentAdminId
  );
  return (
    <main className='mx-auto max-w-7xl p-6 space-y-6 [&_button]:min-h-11 [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-2 [&_button]:border [&_button]:border-gray-200 [&_button]:disabled:opacity-50'>
      <header>
        <h1 className='text-3xl font-semibold'>Support inbox</h1>
        <p>
          One owner per case. Customer replies and private team notes stay
          separate.
        </p>
      </header>
      <div className='flex flex-wrap gap-4'>
        <label>
          <input
            type='checkbox'
            checked={mine}
            onChange={(e) => setMine(e.target.checked)}
          />{' '}
          My cases
        </label>
        <label>
          <input
            type='checkbox'
            checked={closed}
            onChange={(e) => setClosed(e.target.checked)}
          />{' '}
          Include closed
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void act(async () => {
              // A refreshed list alone leaves the editor on its stale revision.
              // Preserve unsent reply text and its idempotency key on refresh.
              if (ticket) await open(ticket.id, false);
            })
          }
        >
          Refresh inbox
        </button>
        {current && (
          <button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await api('/api/admin/support/operators', 'PATCH', {
                  adminId: current.admin_id,
                  available: !current.available,
                  capacity: current.capacity,
                });
              })
            }
          >
            {current.available
              ? 'Available — pause new assignments'
              : 'Unavailable — accept assignments'}
          </button>
        )}
      </div>
      <p role='status'>{notice}</p>
      <div className='grid gap-5 lg:grid-cols-[320px_1fr]'>
        <aside className='space-y-2'>
          {data?.tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => void act(() => open(t.id))}
              className='block w-full rounded-xl border bg-white p-4 text-left'
            >
              <strong>{t.subject}</strong>
              <span className='block text-sm'>
                {t.category} · {t.priority} · {t.status}
              </span>
              <span className='block text-xs'>
                {t.assigned_to
                  ? data.operators.find((o) => o.admin_id === t.assigned_to)
                      ?.name || 'Assigned operator'
                  : 'Unassigned'}
                {t.escalated_at ? ' · Escalated' : ''}
              </span>
            </button>
          ))}
          {data?.tickets.length === 0 && <p>No matching cases.</p>}
        </aside>
        <section className='rounded-xl border bg-white p-5 space-y-4'>
          {ticket ? (
            <>
              <h2 className='text-xl font-semibold'>{ticket.subject}</h2>
              <p className='text-xs'>
                Case {ticket.id} · {ticket.guest_email || 'Registered customer'}{' '}
                · Response review due{' '}
                {new Date(ticket.response_due_at).toLocaleString('en-GB')}
              </p>
              {replies.length === 0 && (
                <p className='whitespace-pre-wrap'>{ticket.message}</p>
              )}
              {replies.map((m) => (
                <article
                  key={m.id}
                  className={`rounded p-3 ${m.internal ? 'bg-amber-50 border border-amber-300' : 'bg-gray-50'}`}
                >
                  <strong className='text-xs'>
                    {m.internal
                      ? `Private team note · ${m.author_label}`
                      : m.author_label}
                  </strong>
                  <p className='whitespace-pre-wrap'>{m.body}</p>
                  <time className='text-xs'>
                    {new Date(m.created_at).toLocaleString('en-GB')}
                  </time>
                </article>
              ))}
              <label className='block'>
                Reply or note
                <textarea
                  className='block w-full rounded border p-3'
                  rows={5}
                  maxLength={5000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              </label>
              <label>
                <input
                  type='checkbox'
                  checked={internal}
                  onChange={(e) => setInternal(e.target.checked)}
                />{' '}
                Private note — never sent to the customer
              </label>
              <button
                className='btn-primary block'
                disabled={busy || !body.trim()}
                onClick={() =>
                  void act(async () => {
                    await api(`/api/admin/support/${ticket.id}`, 'POST', {
                      body,
                      internal,
                      requestId,
                    });
                    await open(ticket.id);
                    setNotice(
                      internal
                        ? 'Private note saved.'
                        : 'Reply saved and notification queued.'
                    );
                  })
                }
              >
                {internal ? 'Save private note' : 'Send customer reply'}
              </button>
              <hr />
              <h3 className='font-semibold'>Ownership and handover</h3>
              <label className='block'>
                Assigned admin
                <select
                  className='block w-full border rounded p-2'
                  value={ticket.assigned_to || ''}
                  onChange={(e) =>
                    setTicket({
                      ...ticket,
                      assigned_to: e.target.value || null,
                    })
                  }
                >
                  <option value=''>Unassigned</option>
                  {data?.operators.map((o) => (
                    <option
                      key={o.admin_id}
                      value={o.admin_id}
                      disabled={!o.available}
                    >
                      {o.name || 'Operator'}
                      {o.available ? '' : ' (unavailable)'}
                    </option>
                  ))}
                </select>
              </label>
              <div className='flex gap-4'>
                <label>
                  Status
                  <select
                    aria-label='Case status'
                    className='block border p-2'
                    value={ticket.status}
                    onChange={(e) =>
                      setTicket({ ...ticket, status: e.target.value })
                    }
                  >
                    {['open', 'in_progress', 'resolved', 'closed'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select
                    aria-label='Case priority'
                    className='block border p-2'
                    value={ticket.priority}
                    onChange={(e) =>
                      setTicket({ ...ticket, priority: e.target.value })
                    }
                  >
                    {['low', 'normal', 'high', 'urgent'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className='block'>
                Reason / handover notes
                <input
                  className='block w-full border rounded p-3'
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button
                disabled={busy || !reason.trim()}
                onClick={() =>
                  void act(async () => {
                    await api(`/api/admin/support/${ticket.id}`, 'PATCH', {
                      revision: ticket.revision,
                      status: ticket.status,
                      assignedTo: ticket.assigned_to,
                      priority: ticket.priority,
                      reason,
                    });
                    await open(ticket.id);
                    setNotice('Case updated.');
                  })
                }
              >
                Save case changes
              </button>
              {ticket.category === 'safety' &&
                ticket.assigned_to === data?.currentAdminId && (
                  <SafetyReview
                    key={ticket.id + '-' + ticket.revision}
                    id={ticket.id}
                    busy={busy}
                    reason={reason}
                    decide={(action) =>
                      void act(async () => {
                        await api(
                          `/api/admin/support/${ticket.id}/safety`,
                          'POST',
                          { revision: ticket.revision, reason, action }
                        );
                        await open(ticket.id);
                        setNotice('Safety case updated.');
                      })
                    }
                  />
                )}
              {ticket.cancellation_contract_id && (
                <fieldset className='space-y-3 rounded-lg border p-4'>
                  <legend>Cancellation review</legend>
                  <p className='text-sm'>
                    Payment and work remain paused. Record the decision before
                    closing this case. This sends both parties an update. A
                    refund or settlement requires a separate payment review.
                  </p>
                  {ticket.cancellation_decision ? (
                    <p>
                      {ticket.cancellation_decision === 'stop'
                        ? 'Release stopped'
                        : 'Settlement review permitted'}
                    </p>
                  ) : ticket.assigned_to !== data?.currentAdminId ? (
                    <p>
                      Only the assigned administrator can record a decision.
                    </p>
                  ) : (
                    <>
                      <p>
                        Enter the decision reason in the notes above (at least
                        10 characters). Once recorded, the decision is final for
                        this case.
                      </p>
                      {(['stop', 'reviewed_settlement'] as const).map(
                        (decision) => (
                          <button
                            type='button'
                            key={decision}
                            disabled={
                              busy ||
                              reason.trim().length < 10 ||
                              !['open', 'in_progress'].includes(ticket.status)
                            }
                            onClick={() =>
                              void act(async () => {
                                await api(
                                  `/api/admin/support/${ticket.id}/cancellation`,
                                  'POST',
                                  {
                                    revision: ticket.revision,
                                    reason,
                                    decision,
                                  }
                                );
                                await open(ticket.id);
                                setNotice(
                                  'Cancellation decision recorded. No funds moved.'
                                );
                              })
                            }
                          >
                            {decision === 'stop'
                              ? 'Keep release stopped'
                              : 'Allow settlement review'}
                          </button>
                        )
                      )}
                    </>
                  )}
                </fieldset>
              )}
            </>
          ) : (
            <p>Select a case to read and reply.</p>
          )}
        </section>
      </div>
      {mfa && (
        <MfaStepUpDialog
          onCancel={() => setMfa(false)}
          onSuccess={() => {
            setMfa(false);
            setNotice('Verified. Review and retry your action.');
          }}
        />
      )}
    </main>
  );
}
