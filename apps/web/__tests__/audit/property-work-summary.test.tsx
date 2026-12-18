import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PropertyWorkSummary } from '@/app/properties/[id]/components/PropertyWorkSummary';
it('shows operational statuses without claiming condition and filters terminal jobs', () => {
  render(
    <PropertyWorkSummary
      jobs={[
        { id: 'assigned-job', title: 'Repair tap', status: 'assigned' },
        { id: 'done-job', title: 'Repair door', status: 'completed' },
        { id: 'draft-job', title: 'Draft repair', status: 'draft' },
      ]}
    />
  );
  expect(screen.getByText('Assigned')).toBeTruthy();
  expect(screen.queryByText('Repair door')).toBeNull();
  expect(screen.queryByText('Critical')).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'Repair tap Assigned' })
      .getAttribute('href')
  ).toBe('/jobs/assigned-job');
  fireEvent.click(screen.getByRole('button', { name: 'All jobs (3)' }));
  expect(screen.getByText('Repair door')).toBeTruthy();
  expect(screen.getByText('Draft')).toBeTruthy();
});
it('does not turn missing history into a physical risk claim', () => {
  render(<PropertyWorkSummary jobs={[]} />);
  expect(screen.getByText('No open jobs recorded.')).toBeTruthy();
  expect(screen.queryByText(/immediate attention/i)).toBeNull();
});

it('expands the work history and labels the original budget separately from payments', () => {
  const jobs = Array.from({ length: 7 }, (_, i) => ({
    id: String(i),
    title: 'Repair ' + i,
    status: 'assigned',
    amount: 50,
  }));
  render(<PropertyWorkSummary propertyId='sample' jobs={jobs} />);
  expect(screen.queryByText('Repair 6')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show all 7 jobs' }));
  expect(screen.getByText('Repair 6')).toBeVisible();
  expect(screen.getAllByText('Budget £50.00')).toHaveLength(7);
  expect(screen.getByRole('link', { name: 'View jobs' })).toHaveAttribute(
    'href',
    '/jobs?property_id=sample'
  );
});

it('keeps archived assignments in history without treating them as open work', () => {
  render(
    <PropertyWorkSummary
      jobs={[
        {
          id: 'old',
          title: 'Old assignment',
          status: 'assigned',
          archived: true,
        },
      ]}
    />
  );
  expect(
    screen.getByRole('button', { name: 'All jobs (1)', pressed: true })
  ).toBeVisible();
  expect(screen.getByText('Archived')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Open jobs (0)' }));
  expect(screen.queryByText('Old assignment')).toBeNull();
});
