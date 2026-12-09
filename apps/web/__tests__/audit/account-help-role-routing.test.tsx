import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AccountHelpPage from '@/app/account/help/page';

const { user, redirect } = vi.hoisted(() => ({
  user: vi.fn(),
  redirect: vi.fn((destination: string) => {
    throw new Error(destination);
  }),
}));
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/lib/auth', () => ({ getCurrentUserFromCookies: user }));
vi.mock('@/app/dashboard/layout', () => ({
  default: ({ children }: React.PropsWithChildren) => (
    <div data-testid='homeowner-shell'>{children}</div>
  ),
}));
vi.mock('@/app/dashboard/components/HomeownerPageWrapper', () => ({
  HomeownerPageWrapper: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock('@/app/contractor/components/ContractorAccountShell', () => ({
  ContractorAccountShell: ({ children }: React.PropsWithChildren) => (
    <div data-testid='contractor-shell'>{children}</div>
  ),
}));
vi.mock('@/components/support/SupportInbox', () => ({
  SupportInbox: ({ signedIn }: { signedIn: boolean }) => (
    <div>{signedIn ? 'Account case inbox' : 'Guest form'}</div>
  ),
}));

afterEach(cleanup);

it.each([
  ['homeowner', '/jobs/job-a', 'homeowner-shell', false],
  ['homeowner', '/landlord/reports', 'homeowner-shell', true],
  ['homeowner', '/agency-work', 'homeowner-shell', true],
  ['homeowner', '/tenant/properties/property-a', 'homeowner-shell', false],
  ['contractor', '/contractor/discover', 'contractor-shell', false],
])(
  'keeps %s opening Help from %s inside their workspace',
  async (role, from, shell, priority) => {
    user.mockResolvedValue({ role, id: 'user-a', email: 'user@example.test' });
    render(await AccountHelpPage({ searchParams: Promise.resolve({ from }) }));
    expect(screen.getByTestId(shell)).toBeTruthy();
    expect(screen.getByText('Account case inbox')).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'Back to your previous page' })
        .getAttribute('href')
    ).toBe(from);
    expect(!!screen.queryByText('Priority support for your workspace')).toBe(
      priority
    );
  }
);

it('routes signed-out and staff visitors to their supported destinations', async () => {
  user.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: 'admin' });
  const query = { searchParams: Promise.resolve({}) };
  await expect(AccountHelpPage(query)).rejects.toThrow(
    '/login?redirect=%2Faccount%2Fhelp'
  );
  await expect(AccountHelpPage(query)).rejects.toThrow('/admin/support');
});

it('keeps searchable answers beside the account support inbox', async () => {
  user.mockResolvedValue({
    role: 'homeowner',
    id: 'user-a',
    email: 'user@example.test',
  });
  render(
    await AccountHelpPage({
      searchParams: Promise.resolve({ from: '/dashboard' }),
    })
  );
  const search = screen.getByLabelText('Search frequently asked questions');
  fireEvent.change(search, {
    target: { value: 'no-faq-contains-this-synthetic-value' },
  });
  expect(screen.getByText('No results found')).toBeTruthy();
  expect(screen.getByText('Account case inbox')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Contact Support' })).toBeNull();
});
