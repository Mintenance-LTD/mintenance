import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { NextUpCard } from '../NextUpCard';
import { TodayRow } from '../TodayRow';

jest.mock('../../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'contractor' } }),
}));
jest.mock('../../../../utils/mobileApiClient', () => ({ mobileApiClient: {} }));
jest.mock('../../../../services/JobContextLocationService', () => ({}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({}),
  useMutation: () => ({ isPending: false }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));

const next = {
  jobId: 'job',
  client: 'Alex',
  type: 'Heating repair',
  time: '10:30',
};
it('only offers contact actions with a destination and keeps them separate from the job', () => {
  const open = jest.fn();
  const message = jest.fn();
  const screen = render(
    <NextUpCard next={next} onOpenJob={open} onMessage={message} />
  );
  expect(screen.queryByLabelText('Call homeowner')).toBeNull();
  expect(screen.getByLabelText('Start trip and share location')).toBeTruthy();
  expect(
    screen.getByText(/shares your live location with the homeowner/)
  ).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Message homeowner'));
  expect(message).toHaveBeenCalledWith('job');
  expect(open).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText(/Open Heating repair/));
  expect(open).toHaveBeenCalledWith('job');
  screen.rerender(
    <NextUpCard
      next={{ ...next, clientPhone: '01234567890' }}
      onOpenJob={open}
    />
  );
  expect(screen.getByLabelText('Call homeowner')).toBeTruthy();
  expect(screen.queryByLabelText('Message homeowner')).toBeNull();
});

it('distinguishes scheduled work from active jobs and never presents budgets as daily cash', () => {
  const stats = { activeJobs: 7, todaysAppointments: 2, monthlyEarnings: 825 };
  const screen = render(<TodayRow stats={stats} />);
  expect(screen.getByText('2')).toBeTruthy();
  expect(screen.getByText('7')).toBeTruthy();
  expect(screen.queryByText(/825|cash/i)).toBeNull();
});
