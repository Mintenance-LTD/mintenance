import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import StatusPage from '@/app/status/page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('reports a failed aggregate check without guessing the affected service', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      status: 503,
      ok: false,
      json: async () => ({ status: 'unhealthy' }),
    })
  );
  render(<StatusPage />);
  expect(await screen.findByText('At least one check failed')).toBeTruthy();
  expect(screen.queryByText('Degraded')).toBeNull();
});

it('distinguishes connection failure from an outage and permits a retry', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        json: async () => ({ status: 'healthy' }),
      })
  );
  render(<StatusPage />);
  expect(
    await screen.findByText('Could not retrieve the current status')
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('Checks passed')).toBeTruthy();
});

it('explains the isolated payment preview without hiding a warning', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    status: 'degraded', paymentTesting: 'isolated-qa',
  })));
  render(<StatusPage />);
  expect(await screen.findByText('Some checks returned a warning')).toBeTruthy();
  expect(screen.getByRole('link', { name: /Check QA service status/ })).toHaveAttribute(
    'href', 'https://mintenance-native-qa-mintenance.vercel.app/api/health'
  );
});
