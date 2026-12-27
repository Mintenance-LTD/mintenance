import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ContractorJourneyBanner } from '@/app/dashboard/components/ContractorJourneyBanner';

vi.unmock('@tanstack/react-query');

const request = vi.fn();
let client: QueryClient;
let visibility: DocumentVisibilityState;
const job = { id: 'job', status: 'assigned' };
const trip = { jobId: job.id, title: 'Garden work', position: null };
function withEstimate(minutes: number, lifetime: number) {
  return {
    ...trip,
    position: {
      contractor: { latitude: 0.1, longitude: 0.1 },
      destination: { latitude: 0.2, longitude: 0.2 },
      etaMinutes: minutes,
      expiresAt: Date.now() + lifetime,
    },
  };
}
const ok = (journey: unknown) => ({
  ok: true,
  json: async () => ({ journey }),
});

beforeEach(() => {
  client = new QueryClient();
  request.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal('fetch', request);
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
    () => visibility
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const banner = (jobs = [job], owner = 'owner') => (
  <QueryClientProvider client={client}>
    <ContractorJourneyBanner ownerId={owner} activeJobs={jobs} />
  </QueryClientProvider>
);
async function advance(ms = 5) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
function setVisibility(value: DocumentVisibilityState) {
  visibility = value;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

it('shows a live ETA and job link, expires the estimate, then removes the trip on arrival', async () => {
  request
    .mockResolvedValueOnce(ok(withEstimate(10, 4_000)))
    .mockResolvedValueOnce(ok(withEstimate(3, 60_000)))
    .mockResolvedValue(ok(null));
  render(banner());
  await advance();
  expect(request).toHaveBeenCalledWith(
    '/api/jobs/travel',
    expect.objectContaining({ cache: 'no-store', signal: expect.anything() })
  );
  expect(screen.getByRole('link').getAttribute('href')).toBe('/jobs/job');
  expect(screen.getByText('Garden work')).toBeTruthy();
  expect(screen.getByText('About 10 minutes away')).toBeTruthy();
  expect(JSON.stringify(client.getQueriesData({}))).not.toMatch(
    /latitude|longitude/
  );
  await advance(4_000);
  expect(screen.queryByText(/minutes away/)).toBeNull();
  expect(screen.getByText(/on the way/)).toBeTruthy();
  await advance(26_000);
  expect(screen.getByText('About 3 minutes away')).toBeTruthy();
  await advance(30_000);
  expect(screen.queryByRole('link')).toBeNull();
});

it('polls only for visible dashboards with an assigned or in-progress job', async () => {
  request.mockResolvedValue(ok(trip));
  const ui = render(banner([]));
  ui.rerender(banner([{ ...job, status: 'posted' }]));
  setVisibility('hidden');
  ui.rerender(banner([{ ...job, status: 'in_progress' }]));
  await advance(60_000);
  expect(request).not.toHaveBeenCalled();
  setVisibility('visible');
  await advance();
  expect(screen.getByText(/on the way/)).toBeTruthy();
  expect(screen.queryByText(/minutes away/)).toBeNull();
  setVisibility('hidden');
  expect(screen.queryByRole('link')).toBeNull();
  await advance(60_000);
  expect(request).toHaveBeenCalledTimes(1);
  setVisibility('visible');
  await advance();
  expect(request).toHaveBeenCalledTimes(2);
  ui.rerender(banner([{ ...job, status: 'completed' }]));
  await advance(60_000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('link')).toBeNull();
});

it('aborts in-flight requests when hidden and rejects other jobs or stale fixes', async () => {
  request
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(ok({ ...trip, jobId: 'other' }))
    .mockResolvedValueOnce(ok(withEstimate(3, -100)))
    .mockResolvedValueOnce({ ok: false });
  const ui = render(banner());
  const signal = request.mock.calls[0][1].signal;
  setVisibility('hidden');
  expect(signal.aborted).toBe(true);
  await advance();
  setVisibility('visible');
  await advance();
  expect(screen.queryByRole('link')).toBeNull();
  await advance(30_000);
  expect(screen.getByText(/on the way/)).toBeTruthy();
  expect(screen.queryByText(/minutes away/)).toBeNull();
  ui.rerender(banner([job], 'other-owner'));
  expect(screen.queryByRole('link')).toBeNull();
  await advance();
  expect(screen.queryByRole('link')).toBeNull();
});
