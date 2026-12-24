'use client';
import React, { useState, useEffect } from 'react';
import {
  safetyReasons,
  safetyHistorySchema,
  type SafetyHistory,
  type SafetyKind,
  type SafetyAction,
} from '@mintenance/api-contracts';
import { useCSRF } from '@/lib/hooks/useCSRF';

async function submit(csrf: string, payload: SafetyAction) {
  const res = await fetch('/api/safety', {
    method: 'POST',
    headers: { 'x-csrf-token': csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Unable to submit. Sign in or contact support.');
  return res.json() as Promise<{ ticketId: string | null }>;
}

export function ContactControls({
  jobId,
  peerId,
  children,
}: {
  jobId: string;
  peerId?: string | null;
  children: React.ReactNode;
}) {
  const { csrfToken } = useCSRF();
  const [blocked, setBlocked] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBlocked(false);
    setNotice('');
    if (!peerId) return;
    const controller = new AbortController();
    setBusy(true);
    void fetch('/api/safety?peerId=' + encodeURIComponent(peerId), {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data = await r.json();
        if (!controller.signal.aborted) setBlocked(data.blocked === true);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice('Could not check contact preferences.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [peerId, jobId]);
  if (!peerId) return <>{children}</>;
  async function toggle() {
    if (!peerId || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const result = await submit(csrfToken || '', {
        action: 'block',
        peerId,
        jobId,
        blocked: !blocked,
      });
      setBlocked(!blocked);
      setNotice(
        result.ticketId
          ? 'A coordination case is open in support.'
          : blocked
            ? 'Your block was removed.'
            : 'Direct messages and calls are paused.'
      );
    } catch {
      setNotice(
        'Could not save your contact preference. Please retry or contact support.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className='flex flex-wrap items-center gap-x-4 border-t px-4 text-sm text-slate-700'>
        <button
          type='button'
          className='min-h-11 underline'
          disabled={busy}
          onClick={() => void toggle()}
        >
          {blocked ? 'Unblock user' : 'Block user'}
        </button>
        <a href='/account/help' className='py-2 underline'>
          Coordinate work through support
        </a>
        {blocked && (
          <span>
            Messages and calls are paused. Job records remain available.
          </span>
        )}
        <span role='status'>{notice}</span>
      </div>
      {!blocked && children}
    </>
  );
}

export function ReportContent({
  kind,
  subjectId,
}: {
  kind: SafetyKind;
  subjectId: string;
}) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState('');
  const [reason, setReason] = useState<keyof typeof safetyReasons>(
    kind === 'message' ? 'harassment' : 'fake'
  );
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const { csrfToken } = useCSRF();
  async function report() {
    if (busy) return;
    setBusy(true);
    try {
      await submit(csrfToken || '', {
        action: 'report',
        kind,
        subjectId,
        reason,
        details,
      });
      setDetails('');
      setOpen(false);
      setNotice('Report received. Follow up in Help and support.');
    } catch {
      setNotice('Sign in to report this item or contact support.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className='text-left text-xs font-normal text-slate-700'>
      <button
        type='button'
        className='min-h-10 underline'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Close report' : 'Report ' + kind}
      </button>
      {open && (
        <div className='space-y-2 rounded-lg border bg-white p-3'>
          <label>
            Reason
            <select
              className='block w-full rounded border p-2 text-sm'
              value={reason}
              onChange={(e) =>
                setReason(e.target.value as keyof typeof safetyReasons)
              }
            >
              {Object.entries(safetyReasons).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            What happened?
            <textarea
              className='block w-full rounded border p-2 text-sm'
              maxLength={1500}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </label>
          <p>
            Include at least five characters. For immediate danger contact
            emergency services.
          </p>
          <button
            className='min-h-11 rounded bg-emerald-900 px-4 text-white disabled:opacity-50'
            type='button'
            disabled={busy || details.trim().length < 5}
            onClick={() => void report()}
          >
            Send report
          </button>
        </div>
      )}
      <span role='status'>{notice}</span>
    </div>
  );
}

export function SafetyDecisions() {
  const [items, setItems] = useState<SafetyHistory['reports']>([]);
  const [selected, setSelected] = useState('');
  const [details, setDetails] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const { csrfToken } = useCSRF();
  async function load() {
    try {
      const r = await fetch('/api/safety', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      setItems(safetyHistorySchema.parse(await r.json()).reports);
    } catch {
      setNotice('Safety history unavailable. Use a support request to appeal.');
    }
  }
  async function appeal() {
    if (busy) return;
    setBusy(true);
    try {
      await submit(csrfToken || '', {
        action: 'appeal',
        reportId: selected,
        details,
      });
      setSelected('');
      setDetails('');
      setNotice('Appeal received for independent review.');
      await load();
    } catch {
      setNotice('Could not send appeal. Please retry or contact support.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) void load();
      }}
      className='mb-3 rounded-lg border p-3 text-sm'
    >
      <summary className='cursor-pointer font-semibold'>
        Safety decisions and appeals
      </summary>
      {items.length === 0 && <p>No decisions to display.</p>}
      {items.map((item) => (
        <div key={item.id} className='mt-3 border-t py-2'>
          <p>
            {item.kind} · {new Date(item.date).toLocaleDateString('en-GB')} ·{' '}
            {item.decision}
          </p>
          {item.appeal && <p>Appeal {item.appeal}</p>}
          {item.canAppeal && (
            <button
              type='button'
              className='min-h-11 underline'
              onClick={() => {
                setSelected(item.id);
                setDetails('');
              }}
            >
              Appeal decision
            </button>
          )}
          {item.canAppeal && selected === item.id && (
            <>
              <label>
                Why should this be reconsidered?
                <textarea
                  maxLength={1500}
                  className='w-full rounded border p-2'
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                />
              </label>
              <button
                type='button'
                className='min-h-11 underline'
                disabled={busy || details.trim().length < 5}
                onClick={() => void appeal()}
              >
                Send appeal
              </button>
            </>
          )}
        </div>
      ))}
      <p role='status'>{notice}</p>
    </details>
  );
}
