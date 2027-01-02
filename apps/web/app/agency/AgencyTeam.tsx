'use client';
import { useState, useEffect } from 'react';
import { fetchWithCsrf } from '@/lib/csrf-client';
import type { Workspace } from './AgencyDashboard';
type Roster = {
  orgId: string;
  members: {
    user_id: string;
    org_role: string;
    profile: { email: string | null } | null;
  }[];
  pendingInvitations: { id: string; invited_email: string; org_role: string }[];
};
export function AgencyTeam({
  workspace,
  userId,
  refresh,
}: {
  workspace: Workspace;
  userId: string;
  refresh: () => void;
}) {
  const [roster, setRoster] = useState<Roster>();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('maintenance_coordinator');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const base = '/api/organizations/' + encodeURIComponent(workspace.id);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const res = await fetch(base + '/members', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error();
      const body: Roster = await res.json();
      if (body.orgId !== workspace.id) throw new Error();
      if (!controller.signal.aborted) setRoster(body);
    }
    void read().catch(() => {
      if (!controller.signal.aborted)
        setError('Couldn’t load the team. Check access and refresh.');
    });
    return () => controller.abort();
  }, [base, workspace.id, reload]);

  async function change(path: string, remove?: string) {
    if (busy || !roster) return;
    if (remove && !window.confirm(remove)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetchWithCsrf(
        base + path,
        remove
          ? { method: 'DELETE' }
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: email.trim(), role }),
            }
      );
      const result = await response.json();
      if (!response.ok) {
        setError(
          result.error?.message ||
            result.message ||
            'Couldn’t update the team. Check access and try again.'
        );
        return;
      }
      if (path.startsWith('/members')) {
        refresh();
        return;
      }
      setNotice(
        remove
          ? 'Invitation revoked.'
          : result.invitationId
            ? 'Invitation sent. Your colleague must accept before they can open the workspace.'
            : result.message || 'Team updated.'
      );
      setEmail('');
      setRoster(undefined);
      setReload((x) => x + 1);
    } catch {
      setError(
        'The request could not be confirmed. Refresh the team before trying again.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      aria-label='Agency team'
      className='mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7'
    >
      <h2 className='text-xl font-semibold'>Your team</h2>
      <p className='mt-2 text-sm text-slate-600'>
        Coordinators manage repairs and landlord contacts. Managers can also
        manage colleagues. Neither role can change your subscription.
      </p>
      <form
        className='mt-5 grid items-end gap-3 md:grid-cols-[1fr_auto_auto]'
        onSubmit={(e) => {
          e.preventDefault();
          void change('/invite');
        }}
      >
        <label className='min-w-0 text-sm font-medium'>
          Colleague’s work email
          <input
            className='mt-2 block min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base'
            required
            type='email'
            autoComplete='off'
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className='text-sm font-medium'>
          Team role
          <select
            className='mt-2 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base'
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value='maintenance_coordinator'>
              Maintenance coordinator
            </option>
            <option value='manager'>Manager</option>
          </select>
        </label>
        <button
          disabled={busy || !roster}
          className='min-h-11 rounded-xl bg-teal-800 px-5 text-sm font-semibold text-white disabled:opacity-50'
        >
          Send invitation
        </button>
      </form>
      {error && (
        <p className='mt-4 text-red-700' role='alert'>
          {error}{' '}
          <button type='button' className='underline' onClick={refresh}>
            Refresh
          </button>
        </p>
      )}
      {notice && (
        <p role='status' className='mt-4 text-teal-800'>
          {notice}
        </p>
      )}
      {roster && (
        <ul className='mt-6 divide-y divide-slate-100 border-t border-slate-100'>
          {roster.members
            .filter((m) =>
              ['owner', 'manager', 'maintenance_coordinator'].includes(
                m.org_role
              )
            )
            .map((m) => (
              <li
                key={m.user_id}
                className='flex flex-wrap items-center justify-between gap-2 py-4 text-sm'
              >
                <div className='min-w-0 break-all'>
                  <strong>
                    {m.profile?.email || 'Team member'}
                    {m.user_id === userId ? ' (you)' : ''}
                  </strong>
                  <p className='capitalize text-slate-600'>
                    {m.org_role.replace(/_/g, ' ')}
                  </p>
                </div>
                {m.user_id !== userId && m.org_role !== 'owner' && (
                  <button
                    className='min-h-11 text-red-800 underline'
                    disabled={busy}
                    onClick={() =>
                      void change(
                        '/members?userId=' + encodeURIComponent(m.user_id),
                        'Remove ' +
                          (m.profile?.email || 'this colleague') +
                          ' from ' +
                          workspace.name +
                          '?'
                      )
                    }
                  >
                    Remove access
                  </button>
                )}
              </li>
            ))}
          {roster.pendingInvitations.map((invite) => (
            <li
              key={invite.id}
              className='flex flex-wrap items-center justify-between gap-2 py-4 text-sm'
            >
              <div className='min-w-0 break-all'>
                <strong>{invite.invited_email}</strong>
                <p className='capitalize text-amber-800'>
                  {invite.org_role.replace(/_/g, ' ')} · Pending
                </p>
              </div>
              <button
                className='min-h-11 text-red-800 underline'
                disabled={busy}
                onClick={() =>
                  void change(
                    '/invite?invitationId=' + encodeURIComponent(invite.id),
                    'Revoke the invitation for ' + invite.invited_email + '?'
                  )
                }
              >
                Revoke invitation
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
