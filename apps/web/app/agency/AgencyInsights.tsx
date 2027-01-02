'use client';
import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  Printer,
  RotateCw,
  CalendarDays,
  Search,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import type { Workspace } from './AgencyDashboard';
import {
  londonDate,
  monthName,
  pounds,
  timing,
  responseTime,
  statementCsv,
  totals,
  type AgencyReport,
  type Section,
  type Certificate,
  type Cost,
  type Contractor,
} from './agency-reports';

const panel =
  'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7';
const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-teal-900 hover:bg-teal-50';
const field =
  'min-h-11 min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:ring-2 focus:ring-teal-700/40';
const hint = 'mt-2 text-sm leading-6 text-slate-600';
const headings = {
  certificates: 'Certificate renewals',
  contractors: 'Contractor performance',
  spending: 'Maintenance spending',
};
const captions = {
  certificates:
    'The latest expiry recorded for each certificate and room. Missing dates need a manual check.',
  contractors:
    'Private assignments sent this month, excluding revoked work. Response time runs from dispatch to acceptance.',
  spending:
    'Changes to invoices and payments recorded on private work orders in the selected month. Corrections can reduce totals.',
};
export function AgencyInsights({
  workspace,
  section,
}: {
  workspace: Workspace;
  section: Section;
}) {
  const today = londonDate();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [reload, retry] = useState(0);
  const [report, setReport] = useState<AgencyReport>();
  const [error, setError] = useState(false);
  const period = section === 'certificates' ? today.slice(0, 7) : month;
  useEffect(() => {
    const abort = new AbortController();
    setReport(undefined);
    setError(false);
    if (!period) return;
    const query = new URLSearchParams({
      orgId: workspace.id,
      section,
      month: period,
    });
    async function load() {
      const res = await fetch('/api/portfolio/operations?' + query, {
        cache: 'no-store',
        signal: abort.signal,
      });
      if (!res.ok) throw Error();
      const body = await res.json();
      if (
        body.orgId !== workspace.id ||
        body.month !== period ||
        body.section !== section ||
        !Array.isArray(body.rows)
      )
        throw Error();
      if (!abort.signal.aborted) setReport(body);
    }
    void load().catch(() => {
      if (!abort.signal.aborted) setError(true);
    });
    return () => abort.abort();
  }, [period, workspace.id, section, reload]);
  return (
    <section className={panel} aria-labelledby='agency-report-title'>
      <div className='flex flex-wrap items-end justify-between gap-4'>
        <div className='max-w-2xl'>
          <h2 className='text-xl font-semibold' id='agency-report-title'>
            {headings[section]}
          </h2>
          <p className={hint}>{captions[section]}</p>
        </div>
        {section === 'certificates' ? (
          workspace.isBillingOwner && (
            <Link className={button} href='/properties/compliance'>
              Manage certificates <ArrowUpRight size={16} />
            </Link>
          )
        ) : (
          <label className='grid min-w-0 gap-1 text-sm font-semibold'>
            <span className='flex items-center gap-2'>
              <CalendarDays size={16} /> Reporting month
            </span>
            <input
              className={field}
              type='month'
              min='1900-01'
              max={today.slice(0, 7)}
              value={month}
              onChange={(e) => {
                setReport(undefined);
                setMonth(e.target.value);
              }}
            />
          </label>
        )}
      </div>
      {error ? (
        <div className='mt-6' role='alert'>
          We couldn’t verify the report for this workspace.{' '}
          <button className={button} onClick={() => retry((x) => x + 1)}>
            <RotateCw size={16} /> Try again
          </button>
        </div>
      ) : !month ? (
        <p className={hint}>Choose a reporting month.</p>
      ) : !report || report.section !== section ? (
        <p role='status' className={hint}>
          Loading records…
        </p>
      ) : report.section === 'certificates' ? (
        <Certificates rows={report.rows} today={today} />
      ) : report.section === 'contractors' ? (
        <Contractors rows={report.rows} />
      ) : (
        <Spending rows={report.rows} month={month} workspace={workspace} />
      )}
    </section>
  );
}
function Metrics({ items }: { items: [string, string | number][] }) {
  return (
    <dl className='my-6 grid grid-cols-2 gap-3 md:grid-cols-4'>
      {items.map(([label, value]) => (
        <div key={label} className='rounded-xl bg-[#f3f7f4] p-4'>
          <dt className='text-sm font-medium text-slate-600'>{label}</dt>
          <dd className='mt-1 break-words text-xl font-semibold tabular-nums text-teal-950 sm:text-2xl'>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
function Certificates({ rows, today }: { rows: Certificate[]; today: string }) {
  const [query, search] = useState(''),
    [filter, select] = useState('All dates');
  const [limit, show] = useState(20);
  const dates = [
    'Expired',
    'Due within 30 days',
    'Due in 31–90 days',
    'Check records',
    'Later',
  ];
  const entries = rows.map((r) => ({ ...r, stage: timing(r.expiry, today) }));
  const items = entries
    .filter(
      (r) =>
        (filter === 'All dates' || r.stage === filter) &&
        [r.property, r.kind?.replace(/_/g, ' '), r.room]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
    )
    .sort(
      (a, b) =>
        dates.indexOf(a.stage) - dates.indexOf(b.stage) ||
        (a.expiry || '').localeCompare(b.expiry || '')
    );
  return (
    <>
      <Metrics
        items={dates
          .slice(0, 4)
          .map((stage) => [
            stage,
            entries.filter((r) => r.stage === stage).length,
          ])}
      />
      <div className='flex flex-wrap gap-3'>
        <label className='relative min-w-0 grow'>
          <Search className='absolute left-3 top-3 text-slate-500' size={18} />
          <span className='sr-only'>Search certificates</span>
          <input
            type='search'
            value={query}
            placeholder='Find a property or certificate'
            className={field + ' w-full pl-10'}
            onChange={(e) => {
              search(e.target.value);
              show(20);
            }}
          />
        </label>
        <select
          aria-label='Expiry window'
          className={field}
          value={filter}
          onChange={(e) => {
            select(e.target.value);
            show(20);
          }}
        >
          {['All dates', ...dates].map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </div>
      <p role='status' className={hint}>
        {items.length === 0
          ? 'No matching records.'
          : items.length + ' ' + (items.length === 1 ? 'record' : 'records')}
      </p>
      <ul className='mt-2 divide-y divide-slate-100'>
        {items.slice(0, limit).map((r, i) => (
          <li
            className='flex flex-wrap items-center justify-between gap-3 py-4'
            key={r.propertyId + '-' + i}
          >
            <div className='min-w-0 break-words'>
              <p className='font-semibold'>{r.property}</p>
              <p className='mt-1 text-sm capitalize text-slate-600'>
                {r.kind
                  ? ['eicr', 'epc'].includes(r.kind)
                    ? r.kind.toUpperCase()
                    : r.kind.replace(/_/g, ' ')
                  : 'No certificate recorded'}
                {r.room ? ' · ' + r.room : ''}
              </p>
            </div>
            <div className='flex flex-wrap items-center gap-3 text-sm'>
              {r.expiry && (
                <time dateTime={r.expiry}>
                  {new Date(r.expiry).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'UTC',
                  })}
                </time>
              )}
              <span
                className={
                  'rounded-full px-3 py-1 text-xs font-semibold ' +
                  (r.stage === 'Expired'
                    ? 'bg-rose-50 text-rose-800'
                    : r.stage === 'Later'
                      ? 'bg-teal-50 text-teal-900'
                      : 'bg-amber-50 text-amber-900')
                }
              >
                {r.stage}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {items.length > limit && (
        <button className={button} onClick={() => show((n) => n + 20)}>
          Show more records
        </button>
      )}
    </>
  );
}
function Contractors({ rows }: { rows: Contractor[] }) {
  const sum = (key: 'sent' | 'accepted' | 'completed') =>
    rows.reduce((n, r) => n + r[key], 0);
  if (!rows.length)
    return (
      <p className={hint}>
        No private assignments for this month. Assign an approved work order
        from the repair inbox to start tracking responses.
      </p>
    );
  return (
    <>
      <Metrics
        items={[
          ['Sent', sum('sent')],
          ['Accepted', sum('accepted')],
          ['Waiting', sum('sent') - sum('accepted')],
          ['Completed', sum('completed')],
        ]}
      />
      <ul className='divide-y divide-slate-100'>
        {rows.map((r, i) => (
          <li
            className='flex flex-wrap items-center justify-between gap-3 py-4'
            key={i}
          >
            <div className='min-w-0 break-words'>
              <h3 className='font-semibold'>{r.name}</h3>
              <p className={hint}>
                {r.accepted} of {r.sent} accepted · {r.completed} completed
              </p>
            </div>
            <p className='text-sm text-slate-600'>
              Average response{' '}
              <strong className='ml-1 text-teal-900'>
                {responseTime(r.minutes)}
              </strong>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
function Spending({
  rows,
  month,
  workspace,
}: {
  rows: Cost[];
  month: string;
  workspace: Workspace;
}) {
  const [selection, set] = useState('');
  const landlords = new Map(
    rows.flatMap((r) =>
      r.landlordId && r.landlord ? [[r.landlordId, r.landlord] as const] : []
    )
  );
  const chosen = selection
    ? rows.filter((r) => (r.landlordId || 'none') === selection)
    : rows;
  const sums = totals(chosen),
    name = landlords.get(selection);
  const highest = Math.max(1, ...chosen.map((r) => Math.abs(r.invoiced)));
  const download = () => {
    if (!name) return;
    const blob = new Blob(['\ufeff', statementCsv(chosen, month, selection)], {
      type: 'text/csv;charset=utf-8',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'maintenance-statement-' + month + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  if (!rows.length)
    return (
      <p role='status' className={hint}>
        No invoices or payments recorded in {monthName(month)}. You can record
        them in the repair inbox under Private work order.
      </p>
    );
  return (
    <>
      <label className='mt-6 grid max-w-md gap-2 text-sm font-semibold'>
        Landlord statement
        <select
          className={field}
          value={selection}
          onChange={(e) => set(e.target.value)}
        >
          <option value=''>All landlords</option>
          {[...landlords].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          {rows.some((r) => !r.landlordId) && (
            <option value='none'>Unallocated costs</option>
          )}
        </select>
      </label>
      {name ? (
        <div className='mt-4 flex flex-wrap gap-3'>
          <button className={button} onClick={download}>
            <Download size={16} />
            Download CSV
          </button>
          <button className={button} onClick={() => window.print()}>
            <Printer size={16} />
            Print or save PDF
          </button>
        </div>
      ) : (
        <p className={hint}>
          Choose a landlord for their monthly statement. Costs without a
          landlord at the time of recording stay separate.
        </p>
      )}
      <div id='agency-statement' className='mt-5'>
        {name && (
          <div className='break-words border-t border-slate-200 pt-5'>
            <p className='text-sm font-medium text-teal-800'>
              {workspace.name} · {monthName(month)}
            </p>
            <h3 className='mt-1 text-xl font-semibold'>
              Maintenance statement for {name}
            </h3>
          </div>
        )}
        <Metrics
          items={[
            ['Invoiced', pounds(sums.invoiced)],
            ['Recorded as paid', pounds(sums.paid)],
            ['Properties', new Set(chosen.map((r) => r.propertyId)).size],
            ['Work orders', chosen.reduce((n, r) => n + r.repairs, 0)],
          ]}
        />
        <ul className='divide-y divide-slate-100'>
          {chosen.map((r) => (
            <li
              key={r.propertyId + '-' + r.landlordId}
              className='break-inside-avoid py-4'
            >
              <div className='flex flex-wrap justify-between gap-3'>
                <div className='min-w-0 break-words'>
                  <h4 className='font-semibold'>{r.property}</h4>
                  {!name && (
                    <p className={hint}>{r.landlord || 'Unallocated'}</p>
                  )}
                </div>
                <p className='text-sm tabular-nums'>
                  {pounds(r.invoiced)} invoiced · {pounds(r.paid)} paid
                </p>
              </div>
              <div className='mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100'>
                <div
                  className={
                    'h-full rounded-full ' +
                    (r.invoiced < 0 ? 'bg-amber-600' : 'bg-teal-700')
                  }
                  style={{
                    width: (Math.abs(r.invoiced) / highest) * 100 + '%',
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
        {name && (
          <p className={hint}>
            Amounts reflect changes recorded on work orders in{' '}
            {monthName(month)}, including corrections. Payments may relate to
            earlier invoices.
          </p>
        )}
      </div>
      {name && (
        <style>
          {
            '@media print{body:has(#agency-statement) *:not(:has(#agency-statement)):not(#agency-statement):not(#agency-statement *){display:none!important}body:has(#agency-statement) *:has(#agency-statement){display:contents!important}#agency-statement{color:black!important}}'
          }
        </style>
      )}
      <p className={hint + ' flex items-start gap-2'}>
        <ShieldCheck size={18} className='shrink-0' /> Only your team can view
        this report. Downloading a statement sends no email or payment.
      </p>
    </>
  );
}
