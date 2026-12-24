'use client';
import { Plus, Inbox, ShieldCheck, Send, MessagesSquare } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useCSRF } from '@/lib/hooks/useCSRF';
import { SafetyDecisions } from './ContentSafety';
type Ticket = {
  id: string;
  subject: string;
  status: string;
  priority: string;
  category: string;
  created_at: string;
};
type Reply = {
  id: string;
  body: string;
  created_at: string;
  author_id: string | null;
  author_label: string;
};
export function SupportInbox({ signedIn }: { signedIn: boolean }) {
  const { csrfToken } = useCSRF();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [opening, setOpening] = useState(false);
  const [listError, setListError] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const closed = selectedTicket?.status === 'closed';
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState('general');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const load = useCallback(async () => {
    if (!signedIn) return;
    const r = await fetch('/api/support/tickets');
    if (!r.ok) throw new Error('Could not load your cases');
    setTickets((await r.json()).tickets || []);
    setListError(false);
  }, [signedIn]);
  useEffect(() => {
    void load().catch(() => setListError(true));
  }, [load]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/support/tickets/${selected}`, {
          signal: controller.signal,
        });
        if (response.ok) {
          const data = await response.json();
          if (!controller.signal.aborted) {
            setReplies(data.messages);
            setSelectedTicket(data.ticket);
            setTickets((prev) =>
              prev.map((t) => (t.id === selected ? data.ticket : t))
            );
          }
        }
      } catch {
        /* Keep the draft and current conversation during a network interruption. */
      }
    }, 15000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [selected]);
  async function open(id: string) {
    setOpening(true);
    try {
      const r = await fetch(`/api/support/tickets/${id}`);
      if (!r.ok) throw new Error('Could not load case');
      const d = await r.json();
      setSelected(id);
      setSelectedTicket(d.ticket);
      setReplies(d.messages);
      setMessage('');
      setRequestId(crypto.randomUUID());
    } catch (e) {
      setResult(e instanceof Error ? e.message : 'Could not load case');
    } finally {
      setOpening(false);
    }
  }
  function changeCase(id: string | null) {
    if (id === selected || busy || opening) return;
    if (
      (message.trim() || (!selected && subject.trim())) &&
      !window.confirm('Discard this draft and switch requests?')
    )
      return;
    setResult('');
    if (id) {
      void open(id);
      return;
    }
    setSelected(null);
    setSelectedTicket(null);
    setSubject('');
    setCategory('general');
    setReplies([]);
    setMessage('');
    setRequestId(crypto.randomUUID());
  }
  async function send() {
    if (closed || busy || opening) return;
    setBusy(true);
    setResult('');
    try {
      const path = selected
        ? `/api/support/tickets/${selected}/messages`
        : signedIn
          ? '/api/support/tickets'
          : '/api/support/contact';
      const body = selected
        ? { body: message, requestId }
        : {
            subject,
            message,
            category,
            requestId,
            ...(!signedIn ? { email } : {}),
          };
      const r = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken || '',
        },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok)
        throw new Error(
          d.error?.message || d.error || 'Could not send message'
        );
      setResult(d.message || 'Reply saved.');
      setMessage('');
      setRequestId(crypto.randomUUID());
      if (!signedIn)
        setResult(
          `Request received. Keep reference ${d.id}. We will reply by email.`
        );
      else {
        if (!selected) setSubject('');
        await load().catch(() => setListError(true));
        await open(selected || d.ticket.id);
      }
    } catch (e) {
      setResult(e instanceof Error ? e.message : 'Could not send message');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className={
        signedIn
          ? 'grid items-start gap-5 lg:grid-cols-[minmax(240px,0.8fr)_minmax(0,2fr)]'
          : ''
      }
    >
      {signedIn && (
        <aside className='rounded-2xl border border-emerald-950/15 bg-white p-4'>
          <SafetyDecisions />
          <div className='flex items-center gap-2 mb-4 font-semibold'>
            <Inbox size={18} className='text-emerald-800' />
            Your requests
          </div>
          <button
            type='button'
            className='flex w-full justify-center items-center gap-2 min-h-11 bg-[var(--me-brand,#176854)] text-white rounded-xl px-3 font-semibold text-sm'
            disabled={busy || opening}
            onClick={() => changeCase(null)}
          >
            <Plus size={17} />
            New request
          </button>
          {listError ? (
            <button
              className='my-3 text-sm underline'
              onClick={() => void load().catch(() => setListError(true))}
            >
              Retry loading requests
            </button>
          ) : (
            !tickets.length && (
              <p className='mt-4 text-sm text-slate-500'>
                Your requests will appear here.
              </p>
            )
          )}
          <div className='mt-3 grid gap-2 max-h-52 lg:max-h-[52vh] overflow-y-auto'>
            {tickets.map((t) => (
              <button
                type='button'
                key={t.id}
                disabled={opening || busy}
                aria-pressed={selected === t.id}
                className='min-w-0 rounded-xl border border-slate-200 px-3 py-3 text-left hover:bg-emerald-50 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50'
                onClick={() => changeCase(t.id)}
              >
                <span className='flex justify-between items-center gap-2 text-xs text-slate-600'>
                  <span className='rounded-full bg-slate-100 px-2 py-1 capitalize'>
                    {t.status.replace(/_/g, ' ')}
                  </span>
                  <time>
                    {new Date(t.created_at).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </time>
                </span>
                <strong className='block mt-2 text-sm [overflow-wrap:anywhere]'>
                  {t.subject}
                </strong>
                <span className='block text-xs capitalize text-slate-600 mt-1'>
                  {t.category}
                </span>
              </button>
            ))}
          </div>
        </aside>
      )}
      <fieldset
        disabled={opening || busy}
        className='min-w-0 rounded-2xl border border-emerald-950/15 bg-white p-5 sm:p-6 space-y-4 text-sm [&_label]:font-semibold [&_input]:mt-1.5 [&_select]:mt-1.5 [&_textarea]:mt-1.5 [&_input]:font-normal [&_textarea]:font-normal [&_select]:font-normal [&_textarea]:rounded-xl [&_input]:rounded-xl [&_select]:rounded-xl [&_input]:border-slate-300 [&_textarea]:border-slate-300 [&_select]:border-slate-300'
      >
        {opening && <p role='status'>Opening request…</p>}
        {selected ? (
          <>
            <h2 className='text-xl font-semibold [overflow-wrap:anywhere]'>
              {selectedTicket?.subject || 'Your conversation'}
            </h2>
            <p className='text-xs text-slate-500 [overflow-wrap:anywhere]'>
              Reference {selected}
            </p>
            {!replies.length && (
              <p className='rounded-xl bg-slate-50 p-4'>
                No messages to display.
              </p>
            )}
            {replies.map((r) => (
              <article
                key={r.id}
                className={
                  'rounded-xl p-4 [overflow-wrap:anywhere] ' +
                  (r.author_label === 'You'
                    ? 'bg-emerald-50 ml-5'
                    : 'bg-slate-50 mr-5')
                }
              >
                <strong className='text-sm'>{r.author_label}</strong>
                <p className='whitespace-pre-wrap'>{r.body}</p>
                <time className='text-xs'>
                  {new Date(r.created_at).toLocaleString('en-GB')}
                </time>
              </article>
            ))}
          </>
        ) : (
          <>
            <h2 className='text-xl font-semibold flex items-center gap-2'>
              <MessagesSquare size={21} className='text-emerald-800' />
              How can we help?
            </h2>
            {!signedIn && (
              <label className='block'>
                Your email
                <input
                  className='block w-full rounded border p-3'
                  type='email'
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            <label className='block'>
              Subject
              <input
                className='block w-full rounded border p-3'
                maxLength={200}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label className='block'>
              Topic
              <select
                className='block w-full rounded border p-3'
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {[
                  'general',
                  'account',
                  'payment',
                  'safety',
                  'cancellation',
                ].map((c) => (
                  <option key={c} value={c}>
                    {c[0].toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {closed ? (
          <p className='rounded-xl bg-slate-50 p-4'>
            This request is closed. Start a new request if you still need help.
          </p>
        ) : (
          <>
            <label className='block'>
              Message
              <textarea
                className='block w-full rounded border p-3'
                rows={5}
                maxLength={5000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>
            <p className='flex gap-2 text-sm text-slate-600'>
              <ShieldCheck size={17} className='shrink-0 text-emerald-800' />
              Keep passwords and full card details out of your message.
            </p>
            <button
              className='inline-flex items-center gap-2 rounded-xl px-4 min-h-11 font-semibold bg-[var(--me-brand,#176854)] text-white disabled:opacity-50'
              disabled={
                busy ||
                !message.trim() ||
                (!selected && !subject.trim()) ||
                (!signedIn && !email.trim())
              }
              onClick={() => void send()}
            >
              <Send size={16} />
              {busy ? 'Saving…' : 'Send message'}
            </button>
          </>
        )}
        {result && <p role='status'>{result}</p>}
      </fieldset>
    </div>
  );
}
