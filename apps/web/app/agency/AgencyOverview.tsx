'use client';
import Link from 'next/link';
import { useState, useEffect } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Users,
  ClipboardList,
  Building2,
  AlarmClock,
  AlertCircle,
  ShieldCheck,
  LayoutDashboard,
  CalendarClock,
  Wallet,
  HardHat,
  Files,
} from 'lucide-react';
import type { Workspace } from './AgencyDashboard';
import { AgencyTeam } from './AgencyTeam';
import { AgencyInsights } from './AgencyInsights';
import { AgencyImport } from './AgencyImport';
import { PortfolioDocumentBranding } from '../portfolio/portfolio-document-branding';
import type { Section } from './agency-reports';

type Page = Section | 'overview' | 'properties';
const pages = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'certificates', label: 'Certificates', icon: CalendarClock },
  { id: 'spending', label: 'Spending', icon: Wallet },
  { id: 'contractors', label: 'Contractors', icon: HardHat },
  { id: 'properties', label: 'Properties & imports', icon: Files },
] as const;

type Stats = {
  orgId: string;
  properties: number;
  team: number;
  open: number;
  urgent: number;
  overdue: number;
  latest: {
    id: string;
    title: string;
    status: string;
    priority: string;
    sla_due_at: string | null;
    property_id: string;
  }[];
};
export function AgencyOverview({
  workspace,
  userId,
  refresh,
}: {
  workspace: Workspace;
  userId: string;
  refresh: () => void;
}) {
  const [refreshKey, reload] = useState(0);
  const management = ['owner', 'manager'].includes(workspace.role);
  const allowed = pages.filter(
    ({ id }) =>
      id === 'overview' ||
      id === 'certificates' ||
      (id === 'properties' ? workspace.isBillingOwner : management)
  );
  const [page, show] = useState<Page>(() =>
    typeof window === 'undefined'
      ? 'overview'
      : (allowed.find(
          (t) =>
            t.id === new URLSearchParams(window.location.search).get('view')
        )?.id ?? 'overview')
  );
  function choose(id: Page) {
    const url = new URL(window.location.href);
    url.searchParams.set('orgId', workspace.id);
    if (id === 'overview') url.searchParams.delete('view');
    else url.searchParams.set('view', id);
    window.history.replaceState(window.history.state, '', url);
    show(id);
  }
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState(false);
  const inbox = '/portfolio?orgId=' + encodeURIComponent(workspace.id);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(
        '/api/portfolio/dashboard?orgId=' + encodeURIComponent(workspace.id),
        { cache: 'no-store', signal: controller.signal }
      );
      if (!response.ok) throw new Error();
      const data: Stats = await response.json();
      if (data.orgId !== workspace.id) throw new Error();
      if (!controller.signal.aborted) setStats(data);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [workspace.id, refreshKey]);
  if (error)
    return (
      <div role='alert'>
        Your workspace couldn’t be loaded.{' '}
        <button onClick={refresh} className='font-semibold underline'>
          Check access again
        </button>
      </div>
    );
  if (!stats) return <p role='status'>Loading agency dashboard…</p>;
  const metrics = [
    {
      label: 'Properties',
      value: stats.properties,
      icon: Building2,
      tone: 'bg-teal-50 text-teal-900',
    },
    {
      label: 'Open repairs',
      value: stats.open,
      icon: ClipboardList,
      tone: 'bg-sky-50 text-sky-900',
    },
    {
      label: 'Urgent',
      value: stats.urgent,
      icon: AlertCircle,
      tone: 'bg-amber-50 text-amber-900',
    },
    {
      label: 'Overdue',
      value: stats.overdue,
      icon: AlarmClock,
      tone: 'bg-rose-50 text-rose-900',
    },
  ];
  return (
    <>
      <div className='mb-7 flex flex-wrap items-end justify-between gap-5'>
        <div className='min-w-0'>
          <p className='text-xs font-bold uppercase tracking-widest text-teal-800'>
            Agency dashboard
          </p>
          <h1 className='my-2 break-words text-3xl font-semibold tracking-tight sm:text-4xl'>
            {workspace.name}
          </h1>
          <p className='flex items-center gap-2 text-sm text-slate-600'>
            <Users size={16} />{' '}
            <span className='capitalize'>
              {workspace.role.replace(/_/g, ' ')}
            </span>{' '}
            · {stats.team} active {stats.team === 1 ? 'member' : 'members'}
          </p>
        </div>
        <Link
          href={inbox}
          className='inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white'
        >
          Open repair inbox <ArrowRight size={17} />
        </Link>
      </div>
      <nav
        aria-label='Agency sections'
        className='mb-6 flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm'
      >
        {allowed.map(({ id, label, icon: Icon }) => (
          <button
            type='button'
            key={id}
            onClick={() => choose(id)}
            aria-current={page === id ? 'page' : undefined}
            className={
              'flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:px-4 ' +
              (id === page
                ? 'bg-[#182923] text-white'
                : 'text-slate-700 hover:bg-teal-50 hover:text-teal-900')
            }
          >
            <Icon size={16} aria-hidden='true' />
            {label}
          </button>
        ))}
      </nav>
      {page === 'properties' && workspace.isBillingOwner ? (
        <div className='space-y-6'>
          <AgencyImport
            orgId={workspace.id}
            onImported={() => reload((x) => x + 1)}
          />
          <section className='rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7'>
            <h2 className='text-xl font-semibold'>Tenant reporting</h2>
            <p className='mt-2 text-sm leading-6 text-slate-600'>
              Create a reporting link for each property. New reports for linked
              properties go to the repair inbox. Tenants can follow progress
              using their private link.
            </p>
            <div className='mt-4 flex flex-wrap gap-3'>
              <Link
                className='inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-800 px-4 text-sm font-semibold text-white hover:bg-teal-900'
                href='/landlord/reporting-links'
              >
                Reporting links <ArrowRight size={16} />
              </Link>
              <Link
                className='inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-teal-900'
                href='/landlord/reports'
              >
                Review reports <ArrowRight size={16} />
              </Link>
            </div>
            <PortfolioDocumentBranding workspaceId={workspace.id} />
          </section>
        </div>
      ) : page !== 'overview' &&
        page !== 'properties' &&
        (page === 'certificates' || management) ? (
        <AgencyInsights key={page} workspace={workspace} section={page} />
      ) : (
        <>
          <dl className='mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5'>
            {metrics.map(({ label, value, icon: Icon, tone }) => (
              <div
                key={label}
                className='rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5'
              >
                <dt className='flex flex-wrap items-center justify-between gap-2 text-sm font-medium'>
                  {label}
                  <span className={'rounded-lg p-2 ' + tone}>
                    <Icon size={18} />
                  </span>
                </dt>
                <dd className='mt-2 text-3xl font-bold tracking-tight'>
                  {value.toLocaleString('en-GB')}
                </dd>
              </div>
            ))}
          </dl>
          <div className='grid gap-6 lg:grid-cols-[1.8fr_1fr]'>
            <section className='min-w-0 rounded-2xl border border-slate-200 bg-white px-5 py-6 shadow-sm sm:px-7'>
              <div className='flex flex-wrap items-center justify-between gap-3'>
                <h2 className='text-xl font-semibold'>Repair queue</h2>
                <Link
                  className='flex items-center gap-2 text-sm font-semibold text-teal-800'
                  href={inbox}
                >
                  All repairs <ArrowRight size={16} />
                </Link>
              </div>
              {stats.latest.length === 0 ? (
                <div className='py-12 text-center'>
                  <ClipboardList
                    className='mx-auto mb-4 text-teal-700'
                    size={32}
                  />
                  <h3 className='font-semibold'>No open repairs</h3>
                  <p className='mt-2 text-sm text-slate-600'>
                    New maintenance tickets for this agency will appear here.
                  </p>
                  <Link
                    className='mt-4 inline-block text-sm font-semibold text-teal-800 underline'
                    href={inbox}
                  >
                    Create a repair ticket
                  </Link>
                </div>
              ) : (
                <>
                  <p className='mb-4 mt-2 text-sm text-slate-500'>
                    Open tickets, earliest deadline first
                  </p>
                  <ul className='divide-y divide-slate-100'>
                    {stats.latest.map((row) => (
                      <li key={row.id}>
                        <Link
                          href={
                            inbox + '&ticketId=' + encodeURIComponent(row.id)
                          }
                          className='flex items-center justify-between gap-3 py-4 hover:text-teal-700'
                        >
                          <div className='min-w-0'>
                            <p className='break-words font-semibold'>
                              {row.title}
                            </p>
                            <p className='mt-1 text-sm text-slate-600'>
                              <span className='capitalize'>
                                {row.status.replace(/_/g, ' ')}
                              </span>{' '}
                              ·{' '}
                              {row.sla_due_at
                                ? 'Due ' +
                                  new Date(row.sla_due_at).toLocaleDateString(
                                    'en-GB',
                                    {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    }
                                  )
                                : 'No deadline'}
                            </p>
                          </div>
                          <span
                            className={
                              'rounded-full px-3 py-1 text-xs font-semibold capitalize ' +
                              (row.priority === 'urgent'
                                ? 'bg-rose-50 text-rose-800'
                                : 'bg-slate-100 text-slate-700')
                            }
                          >
                            {row.priority}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
            <aside className='space-y-5'>
              <div className='rounded-2xl bg-teal-900 p-6 text-white'>
                <ShieldCheck size={26} />
                <h2 className='mb-2 mt-4 text-xl font-semibold'>Team access</h2>
                <p className='text-sm leading-relaxed text-teal-50'>
                  {workspace.isBillingOwner
                    ? 'Your Agency access covers every active colleague in this workspace.'
                    : 'Your agency covers this workspace. Your personal plan stays separate.'}
                </p>
                {workspace.isBillingOwner && (
                  <Link
                    className='mt-4 inline-flex items-center gap-2 text-sm font-semibold underline'
                    href='/homeowner/subscription'
                  >
                    Manage subscription <ArrowUpRight size={15} />
                  </Link>
                )}
              </div>
              <nav
                aria-label='Agency tools'
                className='divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-6 shadow-sm'
              >
                {[
                  [inbox + '&view=crm', 'Landlord contacts'],
                  ...(workspace.isBillingOwner
                    ? [
                        [inbox + '&view=manage', 'Link properties'],
                        ['/properties/add?from=agency', 'Add a property'],
                      ]
                    : []),
                ].map(([href, label]) => (
                  <Link
                    className='flex min-h-14 items-center justify-between gap-2 py-4 text-sm font-semibold text-teal-900'
                    key={label}
                    href={href}
                  >
                    {label}
                    <ArrowRight size={16} />
                  </Link>
                ))}
              </nav>
            </aside>
          </div>
          {['owner', 'manager'].includes(workspace.role) && (
            <AgencyTeam
              workspace={workspace}
              userId={userId}
              refresh={refresh}
            />
          )}
        </>
      )}
    </>
  );
}
