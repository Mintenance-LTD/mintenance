import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { MintEditorialJobsPanel } from '@/app/dashboard/components/mint-editorial/MintEditorialJobsPanel';
afterEach(cleanup);
it.each([
  ['posted', 3, 'Compare bids'],
  ['pending', 2, 'Compare bids'],
  ['posted', 0, 'View details'],
  ['assigned', 3, 'Review upcoming work'],
  ['in_progress', 3, 'Track progress'],
  ['disputed', 1, 'Review dispute'],
  ['completed', 3, 'Review completed work'],
  ['cancelled', 3, 'View details'],
])(
  'shows the current action for %s with %s historical bids',
  (status, bidsCount, action) => {
    render(
      <MintEditorialJobsPanel
        activeJobs={[
          {
            id: 'job-1',
            title: 'Synthetic repair',
            status: String(status),
            bidsCount: Number(bidsCount),
            budget: 100,
            progress: 0,
          },
        ]}
      />
    );
    expect(screen.getByRole('link', { name: String(action) })).toHaveAttribute(
      'href',
      '/jobs/job-1'
    );
    if (status !== 'posted' && status !== 'pending')
      expect(screen.queryByRole('link', { name: 'Compare bids' })).toBeNull();
  }
);

it('puts disputes and pending bids first and keeps actions usable when a signed image expires', () => {
  const job = {
    id: 'a',
    title: 'Replace tap',
    status: 'assigned',
    budget: 150,
    progress: 0,
    bidsCount: 0,
  };
  const { container } = render(
    <MintEditorialJobsPanel
      activeJobs={[
        job,
        {
          ...job,
          id: 'b',
          title: 'Paint doors',
          status: 'posted',
          bidsCount: 1,
          photoUrl: '/expired.jpg',
        },
        { ...job, id: 'c', title: 'Repair tiles', status: 'disputed' },
      ]}
    />
  );
  expect(
    screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent)
  ).toEqual(['Repair tiles', 'Paint doors', 'Replace tap']);
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('1 new bid')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Compare bids' })).toHaveAttribute(
    'href',
    '/jobs/b'
  );
});

it('labels a planned start and links to the schedule without promising a future visit', () => {
  render(
    <MintEditorialJobsPanel
      activeJobs={[
        {
          id: 'scheduled',
          title: 'Repair fence',
          status: 'assigned',
          scheduledDate: '2026-11-20',
          budget: 100,
          bidsCount: 0,
          progress: 0,
        },
      ]}
    />
  );
  expect(screen.getByText('Planned start 20 Nov 2026')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Review schedule' })).toHaveAttribute(
    'href',
    '/jobs/scheduled'
  );
});
