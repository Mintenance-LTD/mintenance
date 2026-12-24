'use client';

import { useState, type FormEvent } from 'react';
import { useAdminFetch } from '@/components/admin/AdminVerificationProvider';
import { useCSRF } from '@/lib/hooks/useCSRF';

const actions = {
  issue: 'Send beta invitation',
  revoke: 'Revoke beta invitation',
  staff: 'Create administrator',
} as const;

type Action = keyof typeof actions;

export function RegistrationInvitations({
  onStaffCreated,
}: {
  onStaffCreated: () => void;
}) {
  const adminFetch = useAdminFetch();
  const { csrfToken, error, refresh } = useCSRF();
  const [action, setAction] = useState<Action>('issue');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const staff = action === 'staff';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csrfToken || pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get('email')).trim().toLowerCase();
    const payload = staff
      ? {
          email,
          firstName: String(fields.get('firstName')).trim(),
          lastName: String(fields.get('lastName')).trim(),
        }
      : { email, action };
    setNotice('');
    setPending(true);
    try {
      const response = await adminFetch(
        staff
          ? '/api/admin/users/create-admin'
          : '/api/admin/users/beta-invitations',
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'x-csrf-token': csrfToken,
          },
          body: JSON.stringify(payload),
        }
      );
      const result = await response.json();
      if (!response.ok || !result?.success) {
        setNotice(
          typeof result?.error?.message === 'string'
            ? result.error.message
            : 'The request failed. Check the address and your verification, then try again.'
        );
        return;
      }
      form.reset();
      setNotice(result.message);
      if (staff) onStaffCreated();
    } catch {
      setNotice(
        'Could not confirm the outcome. Check the admin activity log before retrying.'
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <details className='rounded-2xl bg-white p-5'>
      <summary className='cursor-pointer font-semibold'>
        Manage invitations and staff access
      </summary>
      <p className='mt-2 text-sm'>
        Beta invitations allow one registration using the invited address within
        seven days. Grant staff access only to approved administrators.
      </p>
      <label className='mt-4 block text-sm'>
        Action
        <select
          className='ml-3 rounded-lg border p-2'
          value={action}
          disabled={pending}
          onChange={(event) => {
            setAction(event.target.value as Action);
            setNotice('');
          }}
        >
          {Object.entries(actions).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <form key={action} onSubmit={submit} className='mt-3 space-y-4'>
        <fieldset
          disabled={pending}
          className='flex flex-wrap items-end gap-3 text-sm'
        >
          <label>
            {staff ? 'Staff email (@mintenance.co.uk)' : 'Email address'}
            <input
              required
              name='email'
              type='email'
              maxLength={320}
              autoComplete='off'
              className='block rounded-lg border p-2'
            />
          </label>
          {staff && (
            <>
              <label>
                First name
                <input
                  required
                  name='firstName'
                  maxLength={100}
                  className='block rounded-lg border p-2'
                />
              </label>
              <label>
                Last name
                <input
                  required
                  name='lastName'
                  maxLength={100}
                  className='block rounded-lg border p-2'
                />
              </label>
              <label className='flex w-full items-center gap-2'>
                <input type='checkbox' required />I have verified this
                person&apos;s identity and approval for full administrator
                access.
              </label>
            </>
          )}
          <button
            className='btn btn-primary'
            type='submit'
            disabled={!csrfToken || pending}
          >
            {pending ? 'Working…' : actions[action]}
          </button>
        </fieldset>
      </form>
      {error && (
        <button className='mt-2 underline' type='button' onClick={refresh}>
          Retry security check
        </button>
      )}
      {notice && (
        <p role='status' className='mt-3 text-sm'>
          {notice}
        </p>
      )}
    </details>
  );
}
