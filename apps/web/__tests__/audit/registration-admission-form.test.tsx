// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RegistrationInvitations } from '@/app/admin/users/components/RegistrationInvitations';

const send = vi.hoisted(() => vi.fn());
vi.mock('@/components/admin/AdminVerificationProvider', () => ({
  useAdminFetch: () => send,
}));
vi.mock('@/lib/hooks/useCSRF', () => ({
  useCSRF: () => ({ csrfToken: 'test-csrf' }),
}));
afterEach(() => {
  cleanup();
  send.mockReset();
});

function openForm() {
  const created = vi.fn();
  render(<RegistrationInvitations onStaffCreated={created} />);
  fireEvent.click(screen.getByText('Manage invitations and staff access'));
  expect(send).not.toHaveBeenCalled();
  return created;
}

it('keeps the beta address separate from staff creation and sends a CSRF-protected request', async () => {
  const created = openForm();
  send.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ success: true, message: 'Queued' }),
  });
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'ABC@example.test' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send beta invitation' }));
  await screen.findByText('Queued');
  expect(send).toHaveBeenCalledWith(
    '/api/admin/users/beta-invitations',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'x-csrf-token': 'test-csrf' }),
      body: JSON.stringify({ email: 'abc@example.test', action: 'issue' }),
    })
  );
  expect(created).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Email address')).toHaveValue('');
});

it('leaves a failed revoke visible without retrying', async () => {
  openForm();
  send.mockResolvedValueOnce({
    ok: false,
    json: async () => ({ error: { message: 'No active invitation.' } }),
  });
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: 'revoke' },
  });
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'abc@example.test' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Revoke beta invitation' })
  );
  await screen.findByText('No active invitation.');
  expect(send).toHaveBeenCalledOnce();
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
    email: 'abc@example.test',
    action: 'revoke',
  });
});

it('requires a deliberate confirmation before staff creation', async () => {
  const created = openForm();
  send.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ success: true, message: 'Requested' }),
  });
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: 'staff' },
  });
  fireEvent.change(screen.getByLabelText(/Staff email/), {
    target: { value: 'test@mintenance.co.uk' },
  });
  fireEvent.change(screen.getByLabelText('First name'), {
    target: { value: 'A' },
  });
  fireEvent.change(screen.getByLabelText('Last name'), {
    target: { value: 'Tester' },
  });
  const submit = screen.getByRole('button', { name: 'Create administrator' });
  fireEvent.click(submit);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(submit);
  await screen.findByText('Requested');
  expect(send).toHaveBeenCalledWith(
    '/api/admin/users/create-admin',
    expect.objectContaining({
      body: JSON.stringify({
        email: 'test@mintenance.co.uk',
        firstName: 'A',
        lastName: 'Tester',
      }),
    })
  );
  expect(created).toHaveBeenCalledOnce();
});
