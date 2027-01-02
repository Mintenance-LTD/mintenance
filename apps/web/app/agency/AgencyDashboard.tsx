'use client';
import Link from 'next/link';
import { useState, useEffect } from 'react';
import {
  Building2,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { usePropertyView } from '@/hooks/usePropertyView';
import { fetchWithCsrf } from '@/lib/csrf-client';
import { AgencyOverview } from './AgencyOverview';

export type Workspace = {
  id: string;
  name: string;
  role: string;
  isBillingOwner: boolean;
};
type Setup = {
  workspaces: Workspace[];
  unlinkedProperties: {
    id: string;
    property_name: string | null;
    address: string | null;
  }[];
  canSetUp: boolean;
};
type Intent = { name: string; portfolioSize: number } | null;
type Membership = {
  id: string;
  organization_type: string;
  myRole: string;
  isBillingOwner: boolean;
};
type Props = { userId: string; intent: Intent; preferred?: string };
const primary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-teal-800 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50';
const panel =
  'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7';
const field =
  'mt-2 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-normal text-slate-950';

export function AgencyDashboard({ userId, intent, preferred }: Props) {
  const { accountId, ready, view, setView } = usePropertyView();
  const [setup, setSetup] = useState<Setup>();
  const [orgId, setOrgId] = useState(preferred || '');
  const [lapsed, setLapsed] = useState<Membership[]>([]);
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving && ready && accountId === userId && view !== 'agency')
      setView('agency');
  }, [accountId, view, ready, userId, setView, leaving]);

  useEffect(() => {
    const controller = new AbortController();
    const opts = { cache: 'no-store' as const, signal: controller.signal };
    async function load() {
      const res = await fetch('/api/portfolio/workspace', opts);
      if (!res.ok && res.status !== 402) throw new Error();
      const next: Setup = res.ok
        ? await res.json()
        : { workspaces: [], canSetUp: false, unlinkedProperties: [] };
      let missing: Membership[] = [];
      if (
        !next.workspaces.length ||
        (orgId && !next.workspaces.some((w) => w.id === orgId))
      ) {
        const orgs = await fetch('/api/user/organizations', opts);
        if (!orgs.ok) throw new Error();
        const body: { organizations: Membership[] } = await orgs.json();
        missing = body.organizations.filter(
          (o) =>
            ['agency', 'portfolio', 'property_management'].includes(
              o.organization_type
            ) &&
            ['owner', 'manager', 'maintenance_coordinator'].includes(
              o.myRole
            ) &&
            (!orgId || o.id === orgId)
        );
      }
      if (controller.signal.aborted) return;
      setLapsed(missing);
      setSetup(next);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => controller.abort();
  }, [retry, orgId]);

  function refresh(id: string) {
    setSetup(undefined);
    setLoadError(false);
    setOrgId(id);
    setRetry((x) => x + 1);
    const url = new URL(window.location.href);
    if (id !== orgId) url.searchParams.delete('view');
    if (id) url.searchParams.set('orgId', id);
    else url.searchParams.delete('orgId');
    window.history.replaceState(window.history.state, '', url);
  }
  const workspace = orgId
    ? setup?.workspaces.find((w) => w.id === orgId)
    : setup?.workspaces[0];
  return (
    <main className='min-h-screen bg-[#f3f7f4] text-slate-950'>
      <header className='border-b border-slate-200 bg-white'>
        <div className='mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8'>
          <div className='flex items-center gap-3'>
            <span className='rounded-xl bg-teal-900 p-2 text-white'>
              <Building2 size={20} />
            </span>
            <div className='leading-tight'>
              <strong className='text-lg tracking-tight'>Mintenance</strong>
              <p className='text-xs font-medium text-teal-800'>
                Letting agencies
              </p>
            </div>
          </div>
          {setup && setup.workspaces.length > 1 && (
            <select
              aria-label='Agency workspace'
              className='min-h-11 max-w-full rounded-xl border border-slate-200 bg-white px-3 text-sm sm:max-w-xs'
              value={workspace?.id || ''}
              onChange={(e) => refresh(e.target.value)}
            >
              {!workspace && <option value=''>Choose workspace</option>}
              {setup.workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
          <Link
            href='/dashboard'
            onClick={() => {
              setLeaving(true);
              setView('home');
            }}
            className='flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-800'
          >
            <ArrowLeft size={16} />
            My home
          </Link>
        </div>
      </header>
      <div className='mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12'>
        {loadError ? (
          <section role='alert' className={panel}>
            We couldn’t verify your workspace.{' '}
            <button className='underline' onClick={() => refresh(orgId)}>
              Try again
            </button>
          </section>
        ) : !setup ? (
          <p role='status'>Checking your agency access…</p>
        ) : workspace ? (
          <AgencyOverview
            key={workspace.id}
            workspace={workspace}
            userId={userId}
            refresh={() => refresh(workspace.id)}
          />
        ) : orgId || lapsed.length ? (
          <section className={panel}>
            <h1 className='mb-3 text-2xl font-bold'>Workspace unavailable</h1>
            {lapsed.some((o) => o.isBillingOwner) ? (
              <p>
                Check your Agency plan to restore access for your team.{' '}
                <Link className='underline' href='/homeowner/subscription'>
                  Manage subscription
                </Link>
              </p>
            ) : (
              <p>
                Ask the agency owner to check your membership and their Agency
                plan. You don’t need a personal upgrade to join.
              </p>
            )}
            <button
              className='mt-5 font-semibold text-teal-800 underline'
              onClick={() => refresh('')}
            >
              {orgId ? 'See available workspaces' : 'Check access again'}
            </button>
          </section>
        ) : (
          <AgencySetup setup={setup} intent={intent} refresh={refresh} />
        )}
      </div>
    </main>
  );
}

function AgencySetup({
  setup,
  intent,
  refresh,
}: {
  setup: Setup;
  intent: Intent;
  refresh: (orgId: string) => void;
}) {
  const [name, setName] = useState(intent?.name || '');
  const [propertyId, setPropertyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !propertyId || !setup.canSetUp || name.trim().length < 2)
      return;
    setError('');
    setBusy(true);
    try {
      const response = await fetchWithCsrf('/api/portfolio/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          workspace: { action: 'create', name: name.trim() },
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.orgId) throw new Error();
      refresh(result.orgId);
    } catch {
      setError(
        'We couldn’t link that property. Check your access and refresh before trying again.'
      );
      setBusy(false);
    }
  }
  const hasProperties = setup.unlinkedProperties.length > 0;
  return (
    <div className='grid gap-6 lg:grid-cols-[1.65fr_1fr]'>
      <section className={panel}>
        <p className='text-xs font-bold uppercase tracking-widest text-teal-800'>
          Agency setup
        </p>
        <h1 className='my-3 break-words text-3xl font-semibold tracking-tight sm:text-4xl'>
          {intent?.name || 'Set up your agency'}
        </h1>
        {intent && (
          <p className='mb-4 text-sm text-slate-600'>
            Portfolio estimate · {intent.portfolioSize.toLocaleString('en-GB')}{' '}
            {intent.portfolioSize === 1 ? 'property' : 'properties'}
          </p>
        )}
        <ol className='mt-6 space-y-6 border-t border-slate-200 pt-6'>
          <li>
            <h2 className='text-lg font-semibold'>1. Agency plan</h2>
            {setup.canSetUp ? (
              <p className='mt-1 flex items-center gap-2 text-teal-800'>
                <ShieldCheck size={18} />
                Agency access confirmed
              </p>
            ) : (
              <>
                <p className='my-3 leading-relaxed text-slate-600'>
                  One subscription covers your team. Eligible new customers can
                  review a 30-day trial before checkout. A card is required and
                  billing starts automatically after the trial unless cancelled.
                </p>
                <Link href='/pricing#plan-agency' className={primary}>
                  Review Agency pricing <ArrowRight size={16} />
                </Link>
              </>
            )}
          </li>
          <li>
            <h2 className='text-lg font-semibold'>
              2. Link your first property
            </h2>
            {!setup.canSetUp ? (
              <p className='mt-1 text-slate-600'>
                Choose a property to share once your plan is active.
              </p>
            ) : !hasProperties ? (
              <>
                <p className='mb-4 mt-2 text-slate-600'>
                  Add a property you manage, then confirm which one to share.
                </p>
                <Link className={primary} href='/properties/add?from=agency'>
                  Add a property <ArrowRight size={16} />
                </Link>
              </>
            ) : (
              <form onSubmit={create} className='mt-4 space-y-4'>
                <label className='block text-sm font-semibold'>
                  Agency name
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    minLength={2}
                    maxLength={100}
                    className={field}
                  />
                </label>
                <label className='block text-sm font-semibold'>
                  Property to share
                  <select
                    className={field}
                    required
                    value={propertyId}
                    onChange={(e) => setPropertyId(e.target.value)}
                  >
                    <option value=''>Select a property</option>
                    {setup.unlinkedProperties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {[p.property_name, p.address]
                          .filter(Boolean)
                          .join(' · ') || p.id}
                      </option>
                    ))}
                  </select>
                </label>
                <p className='text-sm text-slate-600'>
                  Only this property will be linked. Your other properties stay
                  separate.
                </p>
                {error && (
                  <p role='alert' className='text-red-700'>
                    {error}
                  </p>
                )}
                <button
                  className={primary}
                  disabled={!propertyId || busy || name.trim().length < 2}
                >
                  {busy ? 'Creating…' : 'Create agency workspace'}
                </button>
              </form>
            )}
          </li>
          <li>
            <h2 className='text-lg font-semibold'>3. Invite your team</h2>
            <p className='mt-1 text-slate-600'>
              Give each colleague their own login and a role in this workspace.
            </p>
          </li>
        </ol>
      </section>
      <aside className='space-y-5'>
        <div className='rounded-2xl bg-teal-900 p-7 text-white'>
          <Users size={27} />
          <h2 className='mb-2 mt-5 text-2xl font-semibold'>
            Joining an agency?
          </h2>
          <p className='leading-relaxed text-teal-50'>
            Open the team invitation sent to your work email. Sign in with that
            address and accept. Your agency covers access.
          </p>
          <button
            onClick={() => refresh('')}
            className='mt-5 flex min-h-11 items-center gap-2 text-sm font-semibold underline'
          >
            <RefreshCw size={15} /> Check access again
          </button>
        </div>
        <Link
          href='/homeowner/subscription'
          className='inline-flex min-h-11 items-center gap-2 px-2 font-semibold text-teal-800'
        >
          Check my subscription <ArrowRight size={16} />
        </Link>
      </aside>
    </div>
  );
}
