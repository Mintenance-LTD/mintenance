'use client';

import { AccountBackLink } from '@/components/account/AccountBackLink';
import {
  RefreshCw,
  ClipboardCheck,
  FileCheck2,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { amountLabel } from '../portfolio/work-order-model';
import {
  agencyRequest,
  dispatchEndpoint,
  DispatchRequestError,
  isClosed,
} from './dispatch-client';
import type { Dispatch } from './dispatch-client';

const button =
  'min-h-11 rounded-lg bg-teal-800 px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:opacity-50';
const secondary =
  'min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-800 disabled:opacity-50';
type Action = 'approve' | 'reject' | 'accept';

export function AgencyWorkInbox({
  viewer,
}: {
  viewer: 'landlord' | 'contractor';
}) {
  const contractor = viewer === 'contractor';
  const [items, setItems] = useState<Dispatch[]>([]);
  const [load, setLoad] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<string>();
  const [confirmation, setConfirmation] = useState<{
    ticketId: string;
    action: Action;
  }>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [stale, setStale] = useState(false);
  const locked = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setItems([]);
    void agencyRequest<{ items: Dispatch[] }>('/api/agency-work', {
      signal: controller.signal,
    })
      .then(({ items }) => {
        if (controller.signal.aborted) return;
        setItems(items.filter((order) => order.viewer === viewer));
        setStale(false);
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load, viewer]);

  async function decide(order: Dispatch, action: Action) {
    if (
      locked.current ||
      stale ||
      loading ||
      isClosed(order) ||
      order.quoteVersion == null ||
      order.quotePence == null
    )
      return;
    locked.current = true;
    setPending(order.ticketId);
    setError('');
    setNotice('');
    try {
      const { dispatch } = await agencyRequest<{ dispatch: Dispatch }>(
        dispatchEndpoint(order.ticketId),
        {
          action: {
            action,
            quoteVersion: order.quoteVersion,
            revision: order.revision,
          },
        }
      );
      if (dispatch?.viewer !== viewer || dispatch.ticketId !== order.ticketId)
        throw new Error(
          'Could not confirm the update. Reload to check its status.'
        );
      setItems((old) =>
        old.map((item) => (item.ticketId === order.ticketId ? dispatch : item))
      );
      setConfirmation(undefined);
      setNotice(
        action === 'accept'
          ? 'Private work order accepted.'
          : action === 'approve'
            ? 'This quote was approved. No payment was made.'
            : 'This quote was declined.'
      );
    } catch (e) {
      if (
        e instanceof DispatchRequestError &&
        [403, 404, 409].includes(e.status)
      ) {
        setStale(true);
        setConfirmation(undefined);
      }
      setError(
        e instanceof Error ? e.message : 'Could not confirm this action.'
      );
    } finally {
      locked.current = false;
      setPending(undefined);
    }
  }

  return (
    <div className='mx-auto max-w-5xl'>
      <AccountBackLink
        href={contractor ? '/contractor/dashboard-enhanced' : '/dashboard'}
      />
      <div className='flex flex-wrap justify-between items-center gap-4 mb-6'>
        <div>
          <h1 className='t-h1 text-3xl font-bold tracking-tight'>
            {contractor ? 'Private work orders' : 'Agency quote approvals'}
          </h1>
          <p className='mt-2 text-sm text-slate-600'>
            {contractor
              ? 'Work assigned directly to you by an agency.'
              : 'Review quotes for properties managed on your behalf.'}
          </p>
        </div>
        <button
          type='button'
          className={
            secondary + ' inline-flex items-center gap-2 hover:bg-slate-50'
          }
          disabled={!!pending || loading}
          onClick={() => {
            setConfirmation(undefined);
            setLoad((v) => v + 1);
          }}
        >
          <RefreshCw
            size={16}
            aria-hidden
            className={loading ? 'animate-spin' : ''}
          />
          Refresh
        </button>
      </div>
      {!contractor && (
        <div className='flex gap-3 rounded-xl bg-[var(--me-brand-soft,#e6f2ed)] text-emerald-950 p-4 text-sm'>
          <ShieldCheck size={20} className='shrink-0' />
          Approval does not make a payment. Check the scope and price before you
          confirm.
        </div>
      )}
      {loading && (
        <p role='status' className='mt-4 text-sm'>
          Loading agency work…
        </p>
      )}
      {error && (
        <p
          role='alert'
          className='mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800'
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role='status'
          className='mt-4 rounded-lg bg-teal-50 p-3 text-sm text-teal-950'
        >
          {notice}
        </p>
      )}
      {!loading && !error && !items.length && (
        <div className='mt-5 flex flex-col items-center gap-3 rounded-2xl bg-white border border-emerald-950/15 py-14 px-6 text-center'>
          <div className='grid size-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-800'>
            <ClipboardCheck size={27} />
          </div>
          <h2 className='text-xl font-semibold'>
            {contractor ? 'No private work orders yet' : 'No quotes to review'}
          </h2>
          <p className='max-w-md text-sm text-slate-600'>
            {contractor
              ? 'Orders will appear here when an agency assigns work to you.'
              : 'When your agency requests a decision, you’ll see the work details and price here.'}
          </p>
        </div>
      )}
      {!stale &&
        items.map((order) => {
          const decision =
            confirmation?.ticketId === order.ticketId
              ? confirmation.action
              : undefined;
          const ready =
            !isClosed(order) &&
            !order.dispatchedAt &&
            !order.decision &&
            order.quoteVersion != null;
          return (
            <section
              className='mt-5 rounded-2xl border border-emerald-950/15 bg-white p-5 sm:p-6'
              key={order.ticketId}
            >
              <div className='flex flex-wrap gap-2 items-center justify-between mb-3'>
                <span className='inline-flex items-center gap-2 text-sm text-emerald-800'>
                  <FileCheck2 size={18} />
                  {contractor ? 'Work order' : 'Agency quote'}
                </span>
                {ready && !contractor && (
                  <span className='text-xs font-semibold rounded-full bg-amber-50 text-amber-900 px-3 py-1'>
                    Awaiting your decision
                  </span>
                )}
              </div>
              <h2 className='break-words text-lg font-semibold'>
                {order.title}
              </h2>
              <p className='mt-2 whitespace-pre-wrap break-words text-sm text-slate-700'>
                {order.quoteScope}
              </p>
              <p className='mt-3 text-base tabular-nums font-semibold'>
                {amountLabel(order.quotePence)}
                {order.quoteVersion != null &&
                  ' · Quote v' + order.quoteVersion}
              </p>
              {isClosed(order) && (
                <p className='mt-2 text-sm text-slate-600'>
                  This repair is closed to new actions.
                </p>
              )}
              {contractor ? (
                order.acceptedAt ? (
                  <p className='mt-2 text-sm text-teal-900'>Accepted</p>
                ) : (
                  order.dispatchedAt &&
                  !isClosed(order) &&
                  !decision && (
                    <button
                      type='button'
                      className={button + ' mt-3'}
                      disabled={!!pending}
                      onClick={() =>
                        setConfirmation({
                          ticketId: order.ticketId,
                          action: 'accept',
                        })
                      }
                    >
                      Review acceptance
                    </button>
                  )
                )
              ) : (
                <>
                  {order.decision && (
                    <p className='mt-2 text-sm text-teal-900'>
                      {order.decision === 'approved' ? 'Approved' : 'Declined'}
                    </p>
                  )}
                  {ready && !decision && (
                    <div className='mt-3 flex flex-wrap gap-2'>
                      <button
                        type='button'
                        className={button}
                        disabled={!!pending}
                        onClick={() =>
                          setConfirmation({
                            ticketId: order.ticketId,
                            action: 'approve',
                          })
                        }
                      >
                        Review approval
                      </button>
                      <button
                        type='button'
                        className={secondary}
                        disabled={!!pending}
                        onClick={() =>
                          setConfirmation({
                            ticketId: order.ticketId,
                            action: 'reject',
                          })
                        }
                      >
                        Review decline
                      </button>
                    </div>
                  )}
                </>
              )}
              {decision && (
                <div className='mt-3 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm'>
                  <p>
                    {decision === 'accept'
                      ? 'Accept this private work order?'
                      : decision === 'approve'
                        ? 'Approve this exact quote?'
                        : 'Decline this exact quote?'}{' '}
                    <strong>
                      {amountLabel(order.quotePence)} · v{order.quoteVersion}
                    </strong>
                  </p>
                  <div className='mt-2 flex flex-wrap gap-2'>
                    <button
                      type='button'
                      className={button}
                      disabled={!!pending}
                      onClick={() => void decide(order, decision)}
                    >
                      {decision === 'accept'
                        ? 'Confirm acceptance'
                        : decision === 'approve'
                          ? 'Confirm approval'
                          : 'Confirm decline'}
                    </button>
                    <button
                      type='button'
                      className={secondary}
                      disabled={!!pending}
                      onClick={() => setConfirmation(undefined)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
    </div>
  );
}
