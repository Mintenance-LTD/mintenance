'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  ListChecks,
  Loader2,
  PoundSterling,
  ReceiptText,
  Send,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { ContractorPageWrapper } from '@/app/contractor/components/ContractorPageWrapper';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { PricingSuggestionCard } from './PricingSuggestionCard';
import { BidJobDetailsPanel } from './BidJobDetailsPanel';
import { BidFormAdvancedMode } from './BidFormAdvancedMode';
import {
  platformFeeBreakdown,
  formatPlatformFeePercent,
} from '@mintenance/shared';
import { calculateBid, money, newLine, linePence } from './bidPricing';
import type {
  BidSubmissionClient2025Props,
  LineItem,
  PricingSuggestion,
  BidJobRoomScope,
} from './bidSubmissionTypes';

const field =
  'mt-2 block min-h-12 w-full min-w-0 rounded-xl border border-[#b7cac0] bg-white px-3 py-3 text-base font-normal text-[#182c24] placeholder:text-[#697970] focus:outline-[#17604f] aria-[invalid=true]:border-[#b84031]';
const card = 'min-w-0 rounded-2xl border border-[#d5e2da] bg-white p-4 sm:p-6';
const label = 'block min-w-0 text-sm font-semibold';
const errorStyle = 'mt-2 text-sm text-[#a13325]';
const segment =
  'inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold text-[#365348] hover:bg-white aria-pressed:bg-[#185e4c] aria-pressed:text-white';
const sessionError =
  'We couldn’t verify this session. Your draft is still here. Try again or sign in again in another tab.';

async function postBidRequest(
  path: '/api/agents/pricing/suggest' | '/api/contractor/submit-bid',
  payload: object
) {
  // Refresh before a write, never replay a bid after an ambiguous network error.
  const headers = await getCsrfHeaders({ fresh: true });
  return fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
}

export function BidSubmissionClient2025({
  job,
  existingBid,
  platformFeeRate,
}: BidSubmissionClient2025Props) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [amount, setAmount] = useState(existingBid?.amount?.toString() ?? '');
  const [advanced, setAdvanced] = useState(
    Boolean(existingBid?.lineItems?.length)
  );
  const [lineItems, setItems] = useState<LineItem[]>(() =>
    existingBid?.lineItems?.length
      ? existingBid.lineItems.map((item, index) => ({
          ...item,
          id: 'saved-' + index,
          type: item.type ?? 'labor',
        }))
      : [newLine('first')]
  );
  const [rate, setRate] = useState(String(existingBid?.taxRate ?? 20));
  const [terms, setTerms] = useState(existingBid?.terms ?? '');
  const [proposal, setProposal] = useState(existingBid?.description ?? '');
  const [days, setDays] = useState(
    existingBid?.estimatedDuration?.toString() ?? ''
  );
  const [start, setStart] = useState(existingBid?.proposedStartDate ?? '');
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [loading, setLoading] = useState(false);
  const [priceError, setPriceError] = useState('');
  const [suggestion, setSuggestion] = useState<PricingSuggestion | null>(null);
  const [rooms, setRooms] = useState<BidJobRoomScope[]>([]);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/jobs/${job.id}/rooms`, {
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && Array.isArray(data?.rooms))
          setRooms(data.rooms);
      })
      .catch(() => {
        /* Room-specific pricing is optional. */
      });
    return () => controller.abort();
  }, [job.id]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const { subtotal, taxAmount, totalAmount, taxRate, validRate, validPrice } =
    calculateBid(amount, rate, advanced ? lineItems : undefined);
  const { platformFee, netToContractor } = platformFeeBreakdown(
    totalAmount,
    platformFeeRate
  );
  const count = proposal.trim().length;
  const today = new Date().toLocaleDateString('sv-SE', {
    timeZone: 'Europe/London',
  });
  const validStart = !!start && start >= today;
  const validDays =
    /^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 365;
  const validProposal = count >= 50 && count <= 5000;
  const valid =
    validPrice && validRate && validProposal && validDays && validStart;
  const hasPrice = validPrice && validRate;
  const button = existingBid ? 'Update Bid' : 'Submit Bid';

  function cancel() {
    if (!dirty || window.confirm('Discard your changes to this bid?')) {
      setDirty(false);
      router.push(`/contractor/bid/${job.id}/details`);
    }
  }

  async function getPricing() {
    if (loading) return;
    setLoading(true);
    setPriceError('');
    setSuggestion(null);
    try {
      const response = await postBidRequest('/api/agents/pricing/suggest', {
        jobId: job.id,
        proposedPrice: hasPrice ? totalAmount : undefined,
      });
      if (response.status === 401 || response.status === 403) {
        setPriceError(sessionError);
        return;
      }
      if (response.status === 404) {
        setPriceError(
          'There aren’t enough similar jobs to suggest a price. You can still enter your own.'
        );
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      const result: PricingSuggestion = data?.suggestion;
      const range = result?.priceRange,
        market = result?.marketData;
      if (
        !range ||
        !market ||
        ![
          range.min,
          range.recommended,
          range.max,
          market.averageBid,
          market.medianBid,
          market.rangeMin,
          market.rangeMax,
        ].every(Number.isFinite) ||
        range.recommended <= 0
      )
        throw new Error();
      setSuggestion(result);
    } catch {
      setPriceError(
        'Pricing help is unavailable. Try again or enter your own price.'
      );
    } finally {
      setLoading(false);
    }
  }

  // Pricing recommendations are compared to the submitted customer total
  // on the server. Convert to a subtotal before applying VAT once.
  function applyPrice(total: number) {
    const base = (total / (1 + taxRate / 100)).toFixed(2);
    setAmount(base);
    setDirty(true);
    setSuggestion(null);
    const actual = calculateBid(base, rate).totalAmount;
    toast.success('Homeowner total updated to ' + money(actual));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setAttempted(true);
    setSubmitError('');
    if (!valid) {
      requestAnimationFrame(() =>
        form.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus()
      );
      return;
    }
    setBusy(true);
    try {
      const response = await postBidRequest('/api/contractor/submit-bid', {
        jobId: job.id,
        proposalText: proposal.trim(),
        bidAmount: totalAmount,
        subtotal,
        taxRate,
        taxAmount,
        totalAmount,
        estimatedDuration: Number(days),
        proposedStartDate: start,
        terms: terms.trim() || undefined,
        lineItems: advanced
          ? lineItems.map((item) => ({
              description: item.description.trim(),
              type: item.type,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              total: linePence(item) / 100,
              unit: item.unit === 'sqm' ? 'sqm' : undefined,
              room_id: item.room_id || undefined,
            }))
          : undefined,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) {
        const message =
          data?.message || data?.errorMessages?.[0] || data?.error;
        setSubmitError(
          response.status === 401 || /csrf/i.test(String(message))
            ? sessionError
            : response.status < 500 && typeof message === 'string'
              ? message
              : 'We couldn’t confirm the bid. Check your bid history before trying again.'
        );
        setBusy(false);
        return;
      }
      setDirty(false);
      toast.success(existingBid ? 'Bid updated' : 'Bid submitted');
      router.push('/contractor/bid');
    } catch {
      setSubmitError(
        'We couldn’t confirm the bid. Your draft is still here. Check your bid history before trying again.'
      );
      setBusy(false);
    }
  }

  return (
    <ContractorPageWrapper className='me-legacy-fit'>
      <div className='mb-5 flex flex-wrap items-center justify-between gap-2'>
        <h1 className='text-3xl font-bold tracking-tight sm:text-4xl'>
          {existingBid ? 'Update your bid' : 'Submit a bid'}
        </h1>
        <button
          type='button'
          onClick={cancel}
          disabled={busy}
          className='min-h-11 rounded-lg px-3 text-sm font-semibold text-[#275848] hover:bg-white'
        >
          Cancel
        </button>
      </div>
      <BidJobDetailsPanel job={job} rooms={rooms} />
      <form
        ref={form}
        noValidate
        onSubmit={submit}
        onChange={() => {
          setDirty(true);
          setSubmitError('');
        }}
        className='mt-5 grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(18rem,1fr)]'
      >
        <fieldset disabled={busy} className='min-w-0 space-y-5'>
          <section className={card}>
            <div className='mb-5 flex flex-wrap items-center justify-between gap-3'>
              <h2 className='text-xl font-bold'>Your price</h2>
              <div
                role='group'
                aria-label='Quote type'
                className='flex min-w-0 grow rounded-xl bg-[#edf3ef] p-1 sm:grow-0'
              >
                <button
                  type='button'
                  className={segment}
                  aria-pressed={!advanced}
                  onClick={() => setAdvanced(false)}
                >
                  <PoundSterling aria-hidden size={16} />
                  Simple
                </button>
                <button
                  type='button'
                  className={segment}
                  aria-pressed={advanced}
                  onClick={() => setAdvanced(true)}
                >
                  <ListChecks aria-hidden size={17} />
                  Itemised
                </button>
              </div>
            </div>
            {advanced && (
              <BidFormAdvancedMode
                lineItems={lineItems}
                rooms={rooms}
                showErrors={attempted}
                onChange={(items) => {
                  setItems(items);
                  setDirty(true);
                }}
              />
            )}
            <div
              className={
                advanced
                  ? 'mt-4 grid gap-3 sm:grid-cols-2'
                  : 'grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(7rem,1fr)]'
              }
            >
              {advanced ? (
                <div className={label}>
                  Subtotal before VAT
                  <p className='mt-2 py-3 text-lg tabular-nums'>
                    {money(subtotal)}
                  </p>
                </div>
              ) : (
                <label className={label}>
                  Subtotal before VAT (£)
                  <input
                    className={field}
                    type='text'
                    inputMode='decimal'
                    autoComplete='off'
                    placeholder='0.00'
                    value={amount}
                    required
                    aria-invalid={attempted && !validPrice}
                    aria-describedby='price-help'
                    onChange={(e) => {
                      setAmount(e.target.value.replace(/^£\s*/, ''));
                      setSuggestion(null);
                    }}
                  />
                </label>
              )}
              <label className={label}>
                VAT rate (%)
                <input
                  type='number'
                  inputMode='decimal'
                  className={field}
                  value={rate}
                  required
                  step='0.01'
                  min='0'
                  max='100'
                  aria-invalid={attempted && !validRate}
                  aria-describedby='price-help'
                  onChange={(e) => {
                    setRate(e.target.value);
                    setSuggestion(null);
                  }}
                />
              </label>
            </div>
            <div id='price-help' className='mt-2 text-sm text-[#476055]'>
              <p>Enter 0 if you don’t charge VAT.</p>
              {attempted && !validPrice && (
                <p className={errorStyle}>
                  {advanced
                    ? 'Check all items and give the quote a positive total.'
                    : 'Enter a positive price with up to two decimal places.'}
                </p>
              )}
              {attempted && !validRate && (
                <p className={errorStyle}>
                  Enter a VAT rate from 0 to 100 with up to two decimal places.
                </p>
              )}
            </div>
            <div className='mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#deebe4] pt-3'>
              <span className='py-2 text-sm font-semibold text-[#164e40] lg:hidden'>
                Homeowner total · {hasPrice ? money(totalAmount) : '—'}
              </span>
              {!advanced && (
                <button
                  type='button'
                  className='inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#e6f3ed] px-3 text-sm font-semibold text-[#145441] hover:bg-[#d7eae2]'
                  onClick={getPricing}
                  disabled={loading}
                >
                  {loading ? (
                    <Loader2 size={17} aria-hidden className='animate-spin' />
                  ) : (
                    <Sparkles size={17} aria-hidden />
                  )}
                  {loading ? 'Checking prices…' : 'AI pricing help'}
                </button>
              )}
            </div>
            {!advanced && priceError && (
              <p className='mt-2 text-sm text-[#81431a]' role='alert'>
                {priceError}
              </p>
            )}
            {!advanced && suggestion && validRate && (
              <div className='mt-4'>
                <PricingSuggestionCard
                  suggestion={suggestion}
                  onApplyPrice={applyPrice}
                  onDismiss={() => setSuggestion(null)}
                />
              </div>
            )}
          </section>
          <section className={card + ' space-y-4'}>
            <h2 className='text-xl font-bold'>Proposal and timing</h2>
            <div>
              <label className={label}>
                Your proposal
                <textarea
                  className={field}
                  rows={4}
                  maxLength={5000}
                  required
                  value={proposal}
                  aria-invalid={attempted && !validProposal}
                  aria-describedby='proposal-count'
                  placeholder='Describe the work, materials and any exclusions.'
                  onChange={(e) => setProposal(e.target.value)}
                />
              </label>
              <div
                id='proposal-count'
                className='mt-1 flex flex-wrap justify-between gap-2 text-sm text-[#486056]'
              >
                <span
                  className={
                    attempted && !validProposal ? 'text-[#a13325]' : ''
                  }
                >
                  {validProposal ? (
                    <span className='inline-flex items-center gap-1'>
                      <Check aria-hidden size={16} />
                      Minimum met
                    </span>
                  ) : count ? (
                    `${50 - count} more ${count === 49 ? 'character' : 'characters'} needed`
                  ) : (
                    'At least 50 characters'
                  )}
                </span>
                <span>{count} / 5,000</span>
              </div>
            </div>
            <div className='grid gap-4 sm:grid-cols-2'>
              <div>
                <label className={label}>
                  Proposed start date
                  <input
                    type='date'
                    className={field}
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                    min={today}
                    required
                    aria-invalid={attempted && !validStart}
                  />
                </label>
                {attempted && !validStart && (
                  <p className={errorStyle}>Choose today or a future date.</p>
                )}
              </div>
              <div>
                <label className={label}>
                  Duration (days)
                  <input
                    type='number'
                    inputMode='numeric'
                    className={field}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                    min={1}
                    max={365}
                    step={1}
                    placeholder='e.g. 2'
                    required
                    aria-invalid={attempted && !validDays}
                  />
                </label>
                {attempted && !validDays && (
                  <p className={errorStyle}>Enter 1 to 365 whole days.</p>
                )}
              </div>
            </div>
            <details open={!!existingBid?.terms}>
              <summary className='cursor-pointer py-3 text-sm font-semibold text-[#185a48]'>
                Additional terms (optional)
              </summary>
              <textarea
                className={field}
                aria-label='Additional terms'
                maxLength={2000}
                rows={3}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                placeholder='Warranty, materials or other conditions'
              />
            </details>
          </section>
        </fieldset>
        <aside className={card + ' lg:sticky lg:top-5'}>
          <h2 className='mb-5 flex items-center gap-2 text-xl font-bold'>
            <ReceiptText aria-hidden size={21} className='text-[#17604f]' />
            Bid summary
          </h2>
          <div className='space-y-3 text-sm tabular-nums [overflow-wrap:anywhere]'>
            <div className='flex flex-wrap justify-between gap-1'>
              <span>Subtotal</span>
              <strong>{validPrice ? money(subtotal) : '—'}</strong>
            </div>
            <div className='flex flex-wrap justify-between gap-1'>
              <span>VAT{validRate ? ' (' + taxRate + '%)' : ''}</span>
              <strong>{hasPrice ? money(taxAmount) : '—'}</strong>
            </div>
            <div
              className='rounded-xl bg-[#155547] p-4 text-white'
              role='status' aria-label='Homeowner total' aria-live='polite'
            >
              <p className='font-medium'>Homeowner total</p>
              <p className='mt-1 text-3xl font-bold tracking-tight'>
                {hasPrice ? money(totalAmount) : '—'}
              </p>
            </div>
            <div className='flex flex-wrap justify-between gap-2 pt-2'>
              <span>
                Platform fee ({formatPlatformFeePercent(platformFeeRate)})
              </span>
              <span>{hasPrice ? '−' + money(platformFee) : '—'}</span>
            </div>
            <div className='flex flex-wrap justify-between gap-2 border-t border-[#dce8e1] pt-3 text-base font-bold'>
              <span>After platform fee</span>
              <span>{hasPrice ? money(netToContractor) : '—'}</span>
            </div>
            <p className='text-sm leading-relaxed text-[#486056]'>
              Includes any VAT you charge. The minimum fee is 50p, capped at the
              bid amount.
            </p>
          </div>
          {attempted && !valid && (
            <p role='alert' className={errorStyle}>
              Check the highlighted fields before sending.
            </p>
          )}
          {submitError && (
            <p role='alert' className={errorStyle}>
              {submitError}
            </p>
          )}
          <button
            type='submit'
            disabled={busy}
            aria-label={button}
            className='mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#17604f] px-4 py-3 font-bold text-white hover:bg-[#124638] disabled:opacity-70'
          >
            <Send aria-hidden size={17} />
            {busy ? 'Sending…' : existingBid ? 'Update bid' : 'Submit bid'}
          </button>
        </aside>
      </form>
    </ContractorPageWrapper>
  );
}
