import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ContractorVerificationPage from '@/app/contractor/(dashboard)/verification/page';
const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  user: { id: 'contractor', admin_verified: true },
}));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: mocks.user }),
}));
vi.mock('@/lib/hooks/useCSRF', () => ({
  useCSRF: () => ({ getCsrfHeaders: vi.fn() }),
}));
vi.mock('@/app/contractor/components/ContractorPageWrapper', () => ({
  ContractorPageWrapper: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  mocks.fetch.mockReset();
  vi.stubGlobal('fetch', mocks.fetch);
});
it('does not present unloaded or failed document data as an unverified account, and supports retry', async () => {
  const docs = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ documents: [] }) });
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url === '/api/contractor/documents') return docs();
    if (url === '/api/verification/my-credentials') return { ok: false };
    throw new Error('Unexpected verification request');
  });
  render(<ContractorVerificationPage />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Loading document review status'
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be loaded'
  );
  expect(screen.queryByText('Not Started')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(/Account review:/)).toHaveTextContent(
    'Admin reviewed'
  );
  expect(docs).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/Account review:/)).toHaveTextContent(
    'does not measure account approval or guarantee workmanship'
  );
});

it('shows current account review independently from the document upload progress', async () => {
  mocks.fetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url === '/api/contractor/documents'
        ? { documents: [] }
        : {
            accountReview: {
              state: 'verified',
              label: 'Admin verified',
              nextSteps: [],
            },
          },
  }));
  render(<ContractorVerificationPage />);
  expect(
    await screen.findByRole('region', { name: 'Account review status' })
  ).toHaveTextContent('Admin verified');
  expect(screen.queryByText(/Admin reviewed/)).toBeNull();
  expect(screen.getByText(/does not measure account approval/)).toBeVisible();
});
