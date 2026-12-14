'use client';

/**
 * NotificationPreferencesForm — user-facing settings for the
 * user_notification_preferences row. Drives /api/user/notification-preferences.
 *
 * Minimum R2 shape: three channel toggles + quiet-hours window +
 * timezone + a list of known notification types the user can mute.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { BellRing, Moon, SlidersHorizontal, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { logger } from '@mintenance/shared';
import { fetchWithCsrf } from '@/lib/csrf-client';
import { ALWAYS_ON_NOTIFICATION_TYPES } from '@mintenance/types';
import { z } from 'zod';
import {
  hasIncompleteQuietHours,
  INCOMPLETE_QUIET_HOURS,
  LEGACY_MANUAL_RELEASE_TYPE,
  MANUAL_RELEASE_TYPE,
} from '@/lib/notifications/preference-rules';

const switchClass =
  'relative h-6 w-11 shrink-0 appearance-none rounded-full border border-slate-400 bg-slate-200 checked:bg-[var(--me-brand,#176854)] checked:border-transparent after:absolute after:top-0.5 after:left-0.5 after:size-[18px] after:rounded-full after:bg-white after:shadow-sm checked:after:translate-x-5 focus-visible:outline-2 focus-visible:outline-offset-2 forced-colors:appearance-auto';
const protectedTypes = new Set<string>(ALWAYS_ON_NOTIFICATION_TYPES);
const preferenceSchema = z.object({
  push_enabled: z.boolean(),
  email_enabled: z.boolean(),
  in_app_enabled: z.boolean(),
  disabled_types: z.array(z.string()),
  quiet_hours_start: z.string().nullable(),
  quiet_hours_end: z.string().nullable(),
  timezone: z.string(),
});

interface Prefs {
  push_enabled: boolean;
  email_enabled: boolean;
  in_app_enabled: boolean;
  disabled_types: string[];
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  timezone: string;
}

// Canonical event names a homeowner or contractor might want to mute.
// Must stay in sync with the `type` values used by
// NotificationService.createNotification() call sites.
const KNOWN_TYPES: Array<{ type: string; label: string }> = [
  {
    type: 'win_back',
    label: 'Return reminders (requires email consent)',
  },
  {
    type: 'job_nearby',
    label: 'Local job opportunities (contractor accounts)',
  },
  { type: 'bid_received', label: 'New bids received' },
  { type: 'quote_amendment_update', label: 'Quote amendment updates' },
  { type: 'bid_accepted', label: 'Bid acceptance updates' },
  { type: 'contract_signed', label: 'Contract signed' },
  {
    type: LEGACY_MANUAL_RELEASE_TYPE,
    label: 'Manual payment release (contractor)',
  },
  {
    type: 'escrow_auto_released',
    label: 'Automatic payment release (homeowner and contractor)',
  },
  { type: 'job_completed', label: 'Job completed' },
  { type: 'property_followup', label: 'Property follow-ups assigned to you' },
  { type: 'changes_requested', label: 'Requested changes to work' },
  { type: 'message_received', label: 'New messages' },
  { type: 'cashflow_digest', label: 'Weekly cash-flow digest (Fridays)' },
];

const DEFAULTS: Prefs = {
  push_enabled: true,
  email_enabled: true,
  in_app_enabled: true,
  disabled_types: [],
  quiet_hours_start: null,
  quiet_hours_end: null,
  timezone: 'UTC',
};

// A handful of common IANA zones. Users in other zones can still type
// into the field (we validate only length server-side) — this list just
// covers the easy cases for the UK/EU rollout.
const COMMON_TIMEZONES = [
  'UTC',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
];

function trimTime(v: string | null): string {
  if (!v) return '';
  // accept HH:MM or HH:MM:SS, show HH:MM
  return v.length >= 5 ? v.slice(0, 5) : v;
}

export function NotificationPreferencesForm({ role }: { role?: string } = {}) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const disabledSet = useMemo(() => {
    const disabled = new Set(prefs.disabled_types);
    if (disabled.has(MANUAL_RELEASE_TYPE))
      disabled.add(LEGACY_MANUAL_RELEASE_TYPE);
    return disabled;
  }, [prefs.disabled_types]);
  const incompleteQuietHours = hasIncompleteQuietHours(
    prefs.quiet_hours_start,
    prefs.quiet_hours_end
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    (async () => {
      try {
        const res = await fetch('/api/user/notification-preferences', {
          credentials: 'include',
        });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const body = preferenceSchema.parse(await res.json());
        if (active) setPrefs(body);
      } catch (err) {
        logger.warn('Failed to load notification preferences', { err });
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  const toggleType = (type: string) => {
    setPrefs((prev) => {
      const next = new Set(prev.disabled_types);
      const wasDisabled =
        next.has(type) ||
        (type === LEGACY_MANUAL_RELEASE_TYPE && next.has(MANUAL_RELEASE_TYPE));
      if (type === LEGACY_MANUAL_RELEASE_TYPE) next.delete(MANUAL_RELEASE_TYPE);
      if (wasDisabled) next.delete(type);
      else next.add(type);
      return { ...prev, disabled_types: Array.from(next) };
    });
  };

  const save = async () => {
    if (loading || loadError || saving || incompleteQuietHours) return;
    setSaving(true);
    try {
      const res = await fetchWithCsrf('/api/user/notification-preferences', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          push_enabled: prefs.push_enabled,
          in_app_enabled: prefs.in_app_enabled,
          disabled_types: prefs.disabled_types.filter(
            (type) => !protectedTypes.has(type)
          ),
          quiet_hours_start: prefs.quiet_hours_start || null,
          quiet_hours_end: prefs.quiet_hours_end || null,
          timezone: prefs.timezone || 'UTC',
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `status ${res.status}`);
      }
      setPrefs(preferenceSchema.parse(await res.json()));
      toast.success('Notification preferences saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className='text-sm text-gray-500'>Loading preferences…</div>;
  }
  if (loadError) {
    return (
      <div role='alert'>
        <p>
          Notification preferences could not be loaded. Your saved settings have
          not changed.
        </p>
        <button
          type='button'
          onClick={() => setLoadAttempt((value) => value + 1)}
        >
          Retry loading preferences
        </button>
      </div>
    );
  }

  return (
    <fieldset
      disabled={saving}
      className='grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]'
    >
      <div className='grid min-w-0 gap-5'>
        <section className='min-w-0 bg-white border border-emerald-950/15 rounded-2xl p-5 sm:p-6'>
          <h2 className='text-lg font-semibold text-gray-900 mb-4 flex gap-2 items-center'>
            <BellRing className='text-emerald-800' size={19} />
            Channels
          </h2>
          <p className='text-sm text-gray-500 mb-4'>
            Choose where alerts appear. Email is managed separately.{' '}
            <a
              className='font-medium underline'
              href='/settings?section=notifications#emailMarketing'
            >
              Manage marketing email consent
            </a>
          </p>
          <p className='text-sm text-emerald-950 rounded-xl bg-emerald-50 p-3 mb-3'>
            Emergency maintenance responsibility alerts remain visible in-app
            and bypass quiet hours and routine event mutes. The push switch
            still applies.
          </p>
          {(
            [
              ['push_enabled', 'Push notifications (mobile app)'],
              ['in_app_enabled', 'In-app notifications'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className='flex cursor-pointer items-center justify-between gap-3 min-h-11 py-2'
            >
              <span className='text-sm text-gray-800'>{label}</span>
              <input
                type='checkbox'
                checked={prefs[key]}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, [key]: e.target.checked }))
                }
                className={switchClass}
              />
            </label>
          ))}
        </section>

        <section className='min-w-0 bg-white border border-emerald-950/15 rounded-2xl p-5 sm:p-6'>
          <h2 className='text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2'>
            <Moon size={19} className='text-emerald-800' />
            Quiet hours
          </h2>
          <p className='text-sm text-gray-500 mb-2'>
            Notifications that support scheduling may be queued until this
            window ends.
          </p>
          <p
            id='quiet-hours-timezone'
            className='mb-3 text-sm font-medium text-gray-700'
          >
            Times use {prefs.timezone || 'UTC'}.
          </p>
          {(prefs.quiet_hours_start || prefs.quiet_hours_end) && (
            <button
              type='button'
              className='text-sm font-semibold text-emerald-800 min-h-10 underline'
              onClick={() =>
                setPrefs((p) => ({
                  ...p,
                  quiet_hours_start: null,
                  quiet_hours_end: null,
                }))
              }
            >
              Clear quiet hours
            </button>
          )}
          <div className='grid grid-cols-2 gap-3 mb-3'>
            <label className='min-w-0 block text-sm'>
              <span className='text-gray-700 font-medium'>Start</span>
              <input
                type='time'
                aria-describedby={
                  incompleteQuietHours
                    ? 'quiet-hours-timezone quiet-hours-error'
                    : 'quiet-hours-timezone'
                }
                aria-invalid={incompleteQuietHours && !prefs.quiet_hours_start}
                value={trimTime(prefs.quiet_hours_start)}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    quiet_hours_start: e.target.value || null,
                  }))
                }
                className='block mt-1 min-w-0 w-full border border-gray-300 rounded-lg px-2 py-2 min-h-11'
              />
            </label>
            <label className='min-w-0 block text-sm'>
              <span className='text-gray-700 font-medium'>End</span>
              <input
                type='time'
                aria-describedby={
                  incompleteQuietHours
                    ? 'quiet-hours-timezone quiet-hours-error'
                    : 'quiet-hours-timezone'
                }
                aria-invalid={incompleteQuietHours && !prefs.quiet_hours_end}
                value={trimTime(prefs.quiet_hours_end)}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    quiet_hours_end: e.target.value || null,
                  }))
                }
                className='block mt-1 min-w-0 w-full border border-gray-300 rounded-lg px-2 py-2 min-h-11'
              />
            </label>
          </div>
          {incompleteQuietHours && (
            <p
              id='quiet-hours-error'
              role='alert'
              className='mb-3 text-sm font-medium text-red-700'
            >
              {INCOMPLETE_QUIET_HOURS}
            </p>
          )}
          <label className='min-w-0 block text-sm'>
            <span className='text-gray-700 font-medium'>Timezone</span>
            <select
              value={
                COMMON_TIMEZONES.includes(prefs.timezone)
                  ? prefs.timezone
                  : 'custom'
              }
              onChange={(e) => {
                if (e.target.value === 'custom') return;
                setPrefs((p) => ({ ...p, timezone: e.target.value }));
              }}
              className='block mt-1 min-w-0 w-full border border-gray-300 rounded-lg px-2 py-2 min-h-11'
            >
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
              {!COMMON_TIMEZONES.includes(prefs.timezone) && (
                <option value='custom'>{prefs.timezone} (custom)</option>
              )}
            </select>
          </label>
        </section>
      </div>

      <section className='min-w-0 bg-white border border-emerald-950/15 rounded-2xl p-5 sm:p-6'>
        <h2 className='text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2'>
          <SlidersHorizontal size={19} className='text-emerald-800' />
          Event alerts
        </h2>
        <p className='text-sm text-gray-500 mb-4'>
          Choose which updates you receive through your enabled channels.
        </p>
        <div className='mb-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-700'>
          <h3 className='font-semibold text-slate-900'>
            <ShieldCheck aria-hidden size={16} className='mr-2 inline' />
            Protected from event mutes
          </h3>
          <p className='mt-1'>
            Payment confirmations, escrow funding, and alerts that a contractor
            is on the way use your enabled in-app and mobile push channels.
            Quiet hours may delay delivery.
          </p>
        </div>
        <div className='divide-y divide-slate-100'>
          {KNOWN_TYPES.filter(
            (t) =>
              !protectedTypes.has(t.type) &&
              (role !== 'homeowner' ||
                ![
                  'job_nearby',
                  'cashflow_digest',
                  LEGACY_MANUAL_RELEASE_TYPE,
                ].includes(t.type))
          ).map((t) => (
            <label
              key={t.type}
              className='flex cursor-pointer items-center justify-between gap-3 min-h-11 py-1.5'
            >
              <span className='text-sm text-gray-800'>{t.label}</span>
              <input
                type='checkbox'
                checked={!disabledSet.has(t.type)}
                onChange={() => toggleType(t.type)}
                className={switchClass}
              />
            </label>
          ))}
        </div>
      </section>

      <div className='lg:col-span-2 flex justify-end'>
        <button
          onClick={save}
          disabled={saving || incompleteQuietHours}
          className='w-full sm:w-auto shadow-sm bg-[var(--me-brand,#176854)] text-white px-6 py-3 rounded-xl font-semibold hover:bg-teal-700 disabled:opacity-50 transition-colors'
        >
          {saving ? 'Saving…' : 'Save preferences'}
        </button>
      </div>
    </fieldset>
  );
}

export default NotificationPreferencesForm;
