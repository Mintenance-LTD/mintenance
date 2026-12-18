import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { NotificationsSection } from '@/app/settings/_components/notifications-section';
import { SupportInbox } from '@/components/support/SupportInbox';
import { AppearanceSection } from '@/app/settings/_components/appearance-section';
import { AssistanceOptions } from './AssistanceOptions';
vi.mock('@/lib/hooks/useCSRF', () => ({
  useCSRF: () => ({ csrfToken: 'test' }),
}));
vi.mock('@/lib/csrf-client', () => ({
  fetchWithCsrf: (...args: Parameters<typeof fetch>) => fetch(...args),
}));
afterEach(() => vi.unstubAllGlobals());
it('loads existing consent and submits only the supported preference key', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ preferences: { marketingEmails: true } })
    )
    .mockResolvedValueOnce(
      Response.json({ preferences: { marketingEmails: false } })
    );
  vi.stubGlobal('fetch', request);
  render(<NotificationsSection />);
  const box = await screen.findByRole('checkbox');
  expect(box).toBeChecked();
  fireEvent.click(box);
  fireEvent.click(screen.getByText('Save changes'));
  await screen.findByText('Email preference saved.');
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
    marketingEmails: false,
  });
});
it('keeps closed cases readable and prevents sending to a closed conversation', async () => {
  const ticket = {
    id: 'demo',
    subject: 'Leaking tap',
    category: 'general',
    created_at: '2026-02-01',
    status: 'closed',
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ tickets: [ticket] }))
    .mockResolvedValueOnce(Response.json({ ticket, messages: [] }));
  vi.stubGlobal('fetch', request);
  render(<SupportInbox signedIn />);
  fireEvent.click(await screen.findByText('Leaking tap'));
  await screen.findByText(/This request is closed/);
  expect(screen.queryByRole('button', { name: 'Send message' })).toBeNull();
  fireEvent.click(screen.getByText('New request'));
  await waitFor(() => expect(screen.getByText('Send message')).toBeDisabled());
});
it('keeps theme links scoped to the correct settings page', () => {
  render(
    <AppearanceSection redirectPath='/contractor/settings?section=appearance' />
  );
  const link = screen.getByRole('link');
  expect(link.getAttribute('href')).toContain(
    encodeURIComponent('/contractor/settings?section=appearance')
  );
});
it('offers job tools instead of automatic approvals', () => {
  render(<AssistanceOptions />);
  expect(screen.getByRole('link', { name: /photo check/ })).toHaveAttribute(
    'href',
    '/jobs/create'
  );
  expect(screen.queryByRole('switch')).toBeNull();
});
