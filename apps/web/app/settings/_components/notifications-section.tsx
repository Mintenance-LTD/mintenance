'use client';
import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { AccountBackLink } from '@/components/account/AccountBackLink';
import { fetchWithCsrf } from '@/lib/csrf-client';

// Marketing consent lives in the profile. Routine alerts are managed by
// the separate notification preferences screen.
const endpoint = '/api/users/notification-preferences';
export function NotificationsSection() {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [checked, setChecked] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void (async () => {
      try {
        const res = await fetch(endpoint, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) throw Error();
        const value = (await res.json()).preferences?.marketingEmails;
        if (typeof value !== 'boolean') throw Error();
        if (!controller.signal.aborted) {
          setSaved(value);
          setChecked(value);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [attempt]);
  async function save() {
    if (saving || saved === null || checked === saved) return;
    setSaving(true);
    setMessage('');
    try {
      const res = await fetchWithCsrf(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marketingEmails: checked }),
      });
      if (
        !res.ok ||
        (await res.json()).preferences?.marketingEmails !== checked
      )
        throw Error();
      setSaved(checked);
      setMessage('Email preference saved.');
    } catch {
      setMessage('Could not save your preference. Please try again.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <section id='emailMarketing'>
      <AccountBackLink
        href='/settings/notifications'
        label='Back to notification settings'
      />
      <h1 className='t-h1'>Marketing emails</h1>
      <p className='mt-2 mb-6 text-sm text-slate-600'>
        Manage offers and product news separately from job and payment alerts.
      </p>
      {failed ? (
        <div role='alert'>
          Could not load your preference.{' '}
          <button className='underline' onClick={() => retry((v) => v + 1)}>
            Retry
          </button>
        </div>
      ) : saved === null ? (
        <p role='status'>Loading email preference…</p>
      ) : (
        <div className='card p-5'>
          <label className='flex cursor-pointer gap-3 items-center font-medium'>
            <Mail size={19} />
            Email me news and offers from Mintenance
            <input
              type='checkbox'
              className='size-5 ml-auto accent-emerald-800'
              checked={checked}
              disabled={saving}
              onChange={(e) => {
                setMessage('');
                setChecked(e.target.checked);
              }}
            />
          </label>
          <div className='mt-6 flex flex-wrap items-center gap-4'>
            <button
              type='button'
              className='btn btn-primary'
              disabled={saving || checked === saved}
              onClick={save}
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            <span role='status'>{message}</span>
          </div>
        </div>
      )}
    </section>
  );
}
