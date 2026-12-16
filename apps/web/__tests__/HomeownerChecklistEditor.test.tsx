import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeownerChecklistEditor } from '@/app/jobs/[id]/components/mint-editorial/HomeownerChecklistEditor';

vi.mock('@/lib/csrf-client', () => ({ getCsrfHeaders: async () => ({}) }));
vi.mock('@mintenance/shared', () => ({ logger: { error: vi.fn() } }));
afterEach(() => {
  vi.unstubAllGlobals();
});

it('retries a failed read and keeps a custom draft when a suggested item is added', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [] }) })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        item: {
          id: 'a',
          label: 'Confirm access instructions',
          completed_at: null,
        },
      }),
    });
  vi.stubGlobal('fetch', request);
  render(<HomeownerChecklistEditor jobId='job' jobStatus='assigned' />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Retry checklist' })
  );
  const input = await screen.findByLabelText('New checklist item');
  fireEvent.change(input, { target: { value: 'Check the gate' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Confirm access instructions' })
  );
  expect(
    await screen.findByLabelText('Remove Confirm access instructions')
  ).toBeInTheDocument();
  expect(input).toHaveValue('Check the gate');
  expect(request).toHaveBeenLastCalledWith(
    '/api/jobs/job/checklist',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ label: 'Confirm access instructions' }),
    })
  );
});
