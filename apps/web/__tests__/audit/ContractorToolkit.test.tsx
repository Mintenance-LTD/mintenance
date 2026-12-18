import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { HandoverChecklist } from '@/app/contractor/(dashboard)/resources/HandoverChecklist';
import { ProfileSharing } from '@/app/contractor/components/ProfileSharing';
import { ChartWithData } from '@/components/ui/ChartWithData';
import { safeCopyToClipboard } from '@/lib/utils/clipboard';

vi.mock('@/lib/utils/clipboard', () => ({ safeCopyToClipboard: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('exports the current handover and resets all ticks locally', () => {
  render(<HandoverChecklist />);
  const link = screen.getByRole('link', { name: 'Download checklist' });
  const contents = () => decodeURIComponent(link.getAttribute('href') || '');
  fireEvent.click(screen.getByLabelText(/approved changes/));
  expect(screen.getByRole('status')).toHaveTextContent('1 of 6');
  expect(contents()).toContain('[x] Check');
  expect(contents()).toContain('[ ] Record');
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(contents()).not.toContain('[x]');
  expect(screen.getByRole('status')).toHaveTextContent('0 of 6');
});

it('offers a selectable link when copying fails', async () => {
  vi.mocked(safeCopyToClipboard).mockResolvedValue(false);
  render(<ProfileSharing contractorId='example' />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  expect(await screen.findByText(/copy it manually/)).toBeVisible();
  const url = window.location.origin + '/contractors/example';
  expect(safeCopyToClipboard).toHaveBeenCalledWith(url);
  expect(screen.getByLabelText('Profile link')).toHaveValue(url);
});

it('does not overwrite the clipboard when sharing is cancelled', async () => {
  const share = vi
    .fn()
    .mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
  vi.stubGlobal('navigator', { share });
  render(<ProfileSharing contractorId='example' />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await waitFor(() => expect(share).toHaveBeenCalledOnce());
  expect(safeCopyToClipboard).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

it('exposes the same series in a labelled table', () => {
  render(
    <ChartWithData
      title='Activity'
      headers={['Month', 'Jobs']}
      rows={[['June', 3]]}
    >
      <svg role='img' />
    </ChartWithData>
  );
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.click(screen.getByText('View figures'));
  expect(screen.getByRole('table', { name: 'Activity' })).toBeVisible();
  expect(screen.getByRole('rowheader')).toHaveTextContent('June');
  expect(screen.getByRole('columnheader', { name: 'Jobs' })).toBeVisible();
  expect(screen.getByRole('cell')).toHaveTextContent('3');
});

it('keeps dynamically mounted chart legends out of the tab order', async () => {
  const { container } = render(
    <ChartWithData title='Jobs' headers={['Month', 'Jobs']} rows={[]}>
      <div data-testid='legend' />
    </ChartWithData>
  );
  const legend = screen.getByTestId('legend');
  legend.tabIndex = 0;
  await waitFor(() => expect(legend.tabIndex).toBe(-1));
  expect(container.querySelector('[role="region"]')).toHaveAttribute(
    'tabindex',
    '0'
  );
});
