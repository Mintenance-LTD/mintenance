'use client';

import Image from 'next/image';
import React, { useEffect, useRef, useState } from 'react';
import { ReportExtras } from '@/app/maintenance/reports/ReportExtras';
import {
  createReportAttempt,
  readReportAttempt,
  storeReportAttempt,
  type ReportAttempt,
} from './submission-recovery';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  ShieldCheck,
} from 'lucide-react';

interface PropertyInfo {
  property_name: string;
  address: string;
  emergencyPhone?: string;
  agency?: {
    displayName: string;
    accentColour: string;
    logoBase64: string | null;
  };
}

function AgencyIdentity({ brand }: { brand: PropertyInfo['agency'] }) {
  if (!brand) return null;
  return (
    <div
      className='mb-6 flex min-w-0 items-center gap-4 rounded-xl border border-l-4 border-slate-200 bg-white px-4 py-3'
      style={{ borderLeftColor: brand.accentColour }}
    >
      {brand.logoBase64 && (
        <Image
          unoptimized
          src={'data:image/jpeg;base64,' + brand.logoBase64}
          alt=''
          width={100}
          height={50}
          className='h-12 w-20 shrink-0 object-contain'
        />
      )}
      <div className='min-w-0'>
        <span className='text-xs font-medium text-slate-600'>
          Property team
        </span>
        <p className='break-words font-semibold text-slate-950'>
          {brand.displayName}
        </p>
      </div>
    </div>
  );
}

function PropertyEmergencyContact({ phone }: { phone?: string }) {
  if (!phone) {
    return (
      <span className='mt-2 block font-semibold'>
        No emergency or out-of-hours number is listed for this property. Use any
        emergency contact details you already have from your property team.
      </span>
    );
  }

  return (
    <a className='mt-2 block font-semibold underline' href={`tel:${phone}`}>
      Call the property emergency contact {phone}
    </a>
  );
}
const CATEGORIES = [
  { value: 'plumbing', label: 'Plumbing' },
  { value: 'electrical', label: 'Electrical' },
  { value: 'heating', label: 'Heating / Boiler' },
  { value: 'structural', label: 'Structural' },
  { value: 'damp_mould', label: 'Damp & Mould' },
  { value: 'pest_control', label: 'Pest Control' },
  { value: 'appliance', label: 'Appliance' },
  { value: 'door_window', label: 'Doors & Windows' },
  { value: 'roof_guttering', label: 'Roof & Guttering' },
  { value: 'garden_exterior', label: 'Garden & Exterior' },
  { value: 'fire_safety', label: 'Fire Safety' },
  { value: 'general', label: 'General / Other' },
] as const;

const URGENCIES = [
  {
    value: 'low',
    label: 'Low',
    description: 'Minor issue, no immediate impact',
  },
  { value: 'medium', label: 'Medium', description: 'Affects everyday use' },
  {
    value: 'high',
    label: 'High',
    description: 'Significant disruption or worsening damage',
  },
  {
    value: 'emergency',
    label: 'Emergency',
    description: 'Immediate danger or serious damage',
  },
];
const input =
  'mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700';
const card = 'rounded-2xl border border-slate-200 bg-white p-5 sm:p-7';
const button =
  'rounded-xl bg-[#2d6a5b] px-5 py-3 font-semibold text-white hover:bg-[#235346] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 disabled:opacity-60';

export function TenantReportForm({ token }: { token: string }) {
  const [state, setState] = useState<
    'loading' | 'ready' | 'submitting' | 'success' | 'unavailable' | 'invalid'
  >('loading');
  const [attempt, setAttempt] = useState(0);
  const [property, setProperty] = useState<PropertyInfo | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [unit, setUnit] = useState('');
  const [category, setCategory] = useState('general');
  const [urgency, setUrgency] = useState('medium');
  const [description, setDescription] = useState('');
  const [reportId, setReportId] = useState('');
  const [conversationUrl, setConversationUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [submission, setSubmission] = useState<ReportAttempt | null>(null);
  const [keepRecovery, setKeepRecovery] = useState(false);
  const [recoveryStorageUnavailable, setRecoveryStorageUnavailable] =
    useState(false);
  const [awaitingAcknowledgment, setAwaitingAcknowledgment] = useState(false);
  const busy = useRef(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let active = true;
    setState('loading');
    async function load() {
      try {
        const response = await fetch(
          '/api/report/' + encodeURIComponent(token),
          { signal: controller.signal, cache: 'no-store' }
        );
        if (!active) return;
        if (response.status === 404 || response.status === 410) {
          setState('invalid');
          return;
        }
        if (!response.ok) throw new Error('Unavailable');
        const data = await response.json();
        if (!data.property) throw new Error('Missing property');
        if (active) {
          setProperty({
            ...data.property,
            agency: data.agency,
            emergencyPhone:
              typeof data.emergency_phone === 'string' &&
              /^\+?[0-9]{7,15}$/.test(data.emergency_phone)
                ? data.emergency_phone
                : undefined,
          });
          setState('ready');
        }
      } catch {
        if (active) setState('unavailable');
      } finally {
        clearTimeout(timer);
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [token, attempt]);

  useEffect(() => {
    const saved = readReportAttempt(token);
    setSubmission(saved);
    setKeepRecovery(!!saved);
  }, [token]);

  useEffect(() => {
    if (state === 'success') resultHeading.current?.focus();
  }, [state]);

  async function sendReport(recover: boolean) {
    if (busy.current) return;
    busy.current = true;
    setState('submitting');
    setError('');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const current = submission ?? createReportAttempt();
      setSubmission(current);
      if (keepRecovery)
        setRecoveryStorageUnavailable(!storeReportAttempt(token, current));
      const response = await fetch('/api/report/' + encodeURIComponent(token), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-report-submission-key': current.key,
        },
        body: JSON.stringify(
          recover
            ? { recover: true }
            : {
                reporter_name: name.trim(),
                reporter_phone: phone.trim() || undefined,
                reporter_email: email.trim() || undefined,
                reporter_unit: unit.trim() || undefined,
                category,
                urgency,
                description: description.trim(),
              }
        ),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(
          response.status === 429
            ? 'Too many attempts. Please wait a minute before trying again.'
            : response.status === 409
              ? 'A report was saved with your earlier details. Recover it to send an update.'
              : failure?.code === 'REPORT_NOT_FOUND'
                ? 'No report was found for this attempt yet. You can send the details below using the same attempt.'
                : response.status === 404 || response.status === 410
                  ? 'This reporting link or recovery attempt is no longer available. Check with your property manager before sending again.'
                  : 'Your report could not be confirmed. Your details are still here. Please try again.'
        );
      }
      const data = await response.json();
      const receiptRoute =
        /^\/maintenance\/reports\/([a-f0-9-]{36})#[a-f0-9]{64}$/;
      const match =
        typeof data.conversation_url === 'string'
          ? receiptRoute.exec(data.conversation_url)
          : null;
      if (!match || data.report_id !== match[1])
        throw new Error(
          'We could not confirm the private link. Retry this attempt to recover it.'
        );
      setReportId(data.report_id);
      setConversationUrl(data.conversation_url);
      setAwaitingAcknowledgment(data.acknowledgment === 'pending');
      setState('success');
    } catch (reason) {
      setError(
        reason instanceof Error &&
          reason.name !== 'AbortError' &&
          !(reason instanceof TypeError)
          ? reason.message
          : 'We could not confirm submission. Retry this attempt to recover the report if it was already saved.'
      );
      setState('ready');
    } finally {
      clearTimeout(timer);
      busy.current = false;
    }
  }

  if (state === 'loading')
    return (
      <div role='status' className={card + ' text-center py-16'}>
        <Loader2
          aria-hidden='true'
          className='mx-auto mb-4 animate-spin text-emerald-700'
        />
        Opening your reporting link...
      </div>
    );
  if (state === 'invalid' || state === 'unavailable')
    return (
      <section className={card + ' text-center'}>
        <h1 className='text-2xl font-semibold'>
          {state === 'invalid'
            ? 'This reporting link is unavailable'
            : 'We could not load the form'}
        </h1>
        <p className='my-4 text-slate-600'>
          {state === 'invalid'
            ? 'Ask your property manager for a new reporting link.'
            : 'There may be a connection or service problem. You can try again.'}
        </p>
        {state === 'unavailable' && (
          <button className={button} onClick={() => setAttempt((v) => v + 1)}>
            Try again
          </button>
        )}
      </section>
    );
  if (state === 'success')
    return (
      <section className={card + ' mx-auto max-w-2xl'}>
        <AgencyIdentity brand={property?.agency} />
        <CheckCircle2
          aria-hidden='true'
          className='mb-4 h-10 w-10 text-emerald-700'
        />
        <h1
          ref={resultHeading}
          tabIndex={-1}
          className='text-3xl font-semibold'
        >
          Your report has been received
        </h1>
        <p className='mt-3 text-slate-600'>
          Your property manager can now review the issue. A repair appointment
          has not been booked.
        </p>
        {awaitingAcknowledgment ? (
          <p
            role='alert'
            className='mt-4 rounded-xl bg-amber-50 p-4 text-amber-950'
          >
            Your emergency report is saved and awaiting human acknowledgment. Do
            not wait for a reply if anyone is in danger. Contact the appropriate
            emergency service.
            <PropertyEmergencyContact phone={property?.emergencyPhone} />
          </p>
        ) : null}
        {reportId && (
          <p className='my-4 break-all text-sm text-slate-600'>
            Report reference: <span className='font-mono'>{reportId}</span>
          </p>
        )}
        {conversationUrl ? (
          <div className='my-6 rounded-xl bg-emerald-50 p-5'>
            <h2 className='font-semibold'>Keep your private update link</h2>
            <p className='my-3 text-sm text-slate-700'>
              Use this link to view replies and send more details without an
              account. Anyone with the link can access this conversation, so
              keep it private.
            </p>
            <div className='flex flex-wrap gap-3'>
              <a href={conversationUrl} className={button}>
                View report and replies
              </a>
              <button
                type='button'
                className='rounded-xl border border-emerald-800 px-4 py-3 font-medium'
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      new URL(conversationUrl, 'https://www.mintenance.co.uk')
                        .href
                    );
                    setCopied(true);
                  } catch {
                    setError(
                      'Open your report and save the page address to keep your link.'
                    );
                  }
                }}
              >
                Copy private link
              </button>
            </div>
            <p role='status' className='mt-2 text-sm'>
              {copied ? 'Private link copied.' : error}
            </p>
          </div>
        ) : (
          <p className='my-5 text-slate-600'>
            Keep your report reference and contact your property manager for
            updates.
          </p>
        )}
        {conversationUrl && (
          <ReportExtras
            reportId={reportId}
            receipt={conversationUrl.split('#')[1]}
          />
        )}
        {keepRecovery && (
          <button
            type='button'
            className='mr-4 mt-3 font-semibold text-emerald-800 underline underline-offset-4'
            onClick={() => {
              storeReportAttempt(token, null);
              setKeepRecovery(false);
            }}
          >
            Forget recovery in this tab
          </button>
        )}
        {recoveryStorageUnavailable && (
          <p role='status'>
            This browser could not save recovery. Copy your private link before
            leaving.
          </p>
        )}
        <button
          className='mt-3 font-semibold text-emerald-800 underline underline-offset-4'
          onClick={() => {
            setDescription('');
            setCategory('general');
            setUrgency('medium');
            setConversationUrl('');
            setReportId('');
            setCopied(false);
            setError('');
            storeReportAttempt(token, null);
            setSubmission(null);
            setKeepRecovery(false);
            setRecoveryStorageUnavailable(false);
            setState('ready');
          }}
        >
          Report another issue
        </button>
      </section>
    );

  return (
    <div>
      <AgencyIdentity brand={property?.agency} />
      <div className='mb-7'>
        <p className='mb-2 text-sm font-semibold uppercase tracking-widest text-emerald-800'>
          Tenant reporting
        </p>
        <h1 className='text-3xl font-semibold tracking-tight sm:text-4xl'>
          Tell us what needs fixing
        </h1>
        <p className='mt-3 text-slate-600'>
          Send the details to your property manager. No account needed.
        </p>
      </div>
      <div className='grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]'>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void sendReport(false);
          }}
          className='min-w-0 space-y-5'
          aria-busy={state === 'submitting'}
        >
          {error && (
            <div
              role='alert'
              className='rounded-xl border border-red-200 bg-red-50 p-4 text-red-800'
            >
              {error}
            </div>
          )}
          {submission && (
            <button
              type='button'
              className='font-semibold text-emerald-800 underline underline-offset-4'
              disabled={state === 'submitting'}
              onClick={() => void sendReport(true)}
            >
              Recover a saved report
            </button>
          )}
          <fieldset disabled={state === 'submitting'} className={card}>
            <legend className='sr-only'>Issue details</legend>
            <h2 className='mb-5 text-xl font-semibold'>
              1. What is the issue?
            </h2>
            <label className='block text-sm font-medium' htmlFor='category'>
              Category
              <select
                id='category'
                className={input}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label
              className='mt-5 block text-sm font-medium'
              htmlFor='description'
            >
              Describe the problem{' '}
              <span className='text-slate-500'>(required)</span>
              <textarea
                id='description'
                className={input + ' min-h-36 resize-y'}
                required
                minLength={10}
                maxLength={5000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-describedby='description-help'
                placeholder='Where is the problem? When did it start? How is it affecting you?'
              />
            </label>
            <p id='description-help' className='mt-2 text-sm text-slate-500'>
              At least 10 characters. {description.length.toLocaleString()} /
              5,000
            </p>
            <label className='mt-5 block text-sm font-medium' htmlFor='unit'>
              Flat or unit <span className='text-slate-500'>(optional)</span>
              <input
                id='unit'
                className={input}
                maxLength={120}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder='For example, Flat 2A'
              />
            </label>
          </fieldset>
          <fieldset disabled={state === 'submitting'} className={card}>
            <legend className='sr-only'>Urgency</legend>
            <h2 className='mb-2 text-xl font-semibold'>2. How urgent is it?</h2>
            <p className='mb-4 text-sm text-slate-600'>
              This helps your property manager prioritise. Response times are
              not guaranteed.
            </p>
            <div className='grid gap-3 sm:grid-cols-2'>
              {URGENCIES.map((option) => (
                <label
                  key={option.value}
                  className={
                    'flex cursor-pointer items-start gap-3 rounded-xl border p-4 ' +
                    (urgency === option.value
                      ? 'border-emerald-700 bg-emerald-50'
                      : 'border-slate-200')
                  }
                >
                  <input
                    type='radio'
                    name='urgency'
                    value={option.value}
                    checked={urgency === option.value}
                    onChange={(e) => setUrgency(e.target.value)}
                    className='mt-1 h-4 w-4 accent-emerald-800'
                  />
                  <span>
                    <span className='block font-semibold'>{option.label}</span>
                    <span className='mt-1 block text-sm text-slate-600'>
                      {option.description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {urgency === 'emergency' && (
              <p
                role='alert'
                className='mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950'
              >
                Do not wait for a reply here if there is immediate danger.
                Contact the appropriate emergency service.
                <PropertyEmergencyContact phone={property?.emergencyPhone} />
              </p>
            )}
          </fieldset>
          <fieldset disabled={state === 'submitting'} className={card}>
            <legend className='sr-only'>Contact details</legend>
            <h2 className='mb-2 text-xl font-semibold'>
              3. How can we contact you?
            </h2>
            <p className='mb-5 text-sm text-slate-600'>
              Phone and email are optional. After sending, you can add photos
              and confirm your email for updates. You will receive a private
              link for replies after submitting.
            </p>
            <label className='block text-sm font-medium' htmlFor='name'>
              Your name <span className='text-slate-500'>(required)</span>
              <input
                id='name'
                autoComplete='name'
                required
                minLength={2}
                maxLength={200}
                className={input}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className='mt-5 grid gap-5 sm:grid-cols-2'>
              <label className='block text-sm font-medium' htmlFor='phone'>
                Phone (optional)
                <input
                  id='phone'
                  autoComplete='tel'
                  type='tel'
                  maxLength={50}
                  className={input}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
              <label className='block text-sm font-medium' htmlFor='email'>
                Email (optional)
                <input
                  id='email'
                  autoComplete='email'
                  type='email'
                  maxLength={254}
                  className={input}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            </div>
          </fieldset>
          <p className='text-sm leading-relaxed text-slate-600'>
            Your report and contact details are shared with your property
            manager to handle this issue. Read our{' '}
            <a
              href='/privacy'
              className='font-medium text-emerald-800 underline'
            >
              privacy policy
            </a>
            .
          </p>
          <label className='flex items-start gap-2 text-sm text-slate-700'>
            <input
              type='checkbox'
              className='mt-1 accent-emerald-800'
              checked={keepRecovery}
              disabled={state === 'submitting'}
              onChange={(event) => {
                const keep = event.target.checked;
                setKeepRecovery(keep);
                const saved = storeReportAttempt(
                  token,
                  keep ? submission : null
                );
                setRecoveryStorageUnavailable(keep && !saved);
              }}
            />
            Allow recovery in this tab for one hour. Use this only on a private
            device.
          </label>
          {recoveryStorageUnavailable && (
            <p role='status'>
              This browser could not save recovery. Keep this page open to
              retry.
            </p>
          )}
          <button
            type='submit'
            className={
              button + ' flex w-full items-center justify-center gap-2'
            }
            disabled={
              state === 'submitting' ||
              name.trim().length < 2 ||
              description.trim().length < 10
            }
          >
            {state === 'submitting' && (
              <Loader2 aria-hidden='true' className='h-5 w-5 animate-spin' />
            )}
            {state === 'submitting'
              ? 'Sending your report...'
              : 'Send maintenance report'}
          </button>
        </form>
        <aside className='order-first space-y-4 lg:order-last'>
          {property && (
            <div className={card}>
              <MapPin
                aria-hidden='true'
                className='mb-3 h-5 w-5 text-emerald-800'
              />
              <p className='text-sm text-slate-600'>Reporting an issue at</p>
              <h2 className='mt-1 font-semibold'>{property.property_name}</h2>
              <p className='mt-1 text-sm text-slate-600'>{property.address}</p>
            </div>
          )}
          <div className='hidden rounded-2xl bg-[#e4eee8] p-5 lg:block'>
            <ShieldCheck aria-hidden='true' className='mb-3 h-5 w-5' />
            <h2 className='font-semibold'>What happens next?</h2>
            <ol className='mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700'>
              <li>Your property manager reviews the report.</li>
              <li>Keep your private link to view replies.</li>
              <li>They can discuss access and any next steps with you.</li>
            </ol>
          </div>
          <p className='flex gap-2 px-1 text-sm leading-relaxed text-slate-600'>
            <AlertTriangle
              aria-hidden='true'
              className='mt-1 h-4 w-4 shrink-0'
            />
            This form is not an emergency response service.
          </p>
        </aside>
      </div>
    </div>
  );
}
