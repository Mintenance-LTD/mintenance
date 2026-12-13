import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { BidsReceived } from '../BidsReceived';
import { DashboardAppointmentsSection } from '../components/DashboardAppointmentsSection';
import {
  getPriorityCTA,
  type CTAContext,
} from '../../job-details/JobDetailsCTA';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('../../job-details/ReadyToStartCTA', () => ({
  ReadyToStartCTA: () => null,
}));
jest.mock('../../../components/skeletons/Skeleton', () => ({
  Skeleton: () => null,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
beforeEach(() => mockNavigate.mockClear());

it('opens the selected visit and handles missing dates', () => {
  const screen = render(
    <DashboardAppointmentsSection
      appointments={[
        {
          id: 'a',
          title: 'Boiler check',
          date: '2026-12-18',
          time: '14:15:00',
        },
        { id: 'b', title: '', date: '', time: '' },
      ]}
    />
  );
  expect(screen.queryByText('Invalid Date')).toBeNull();
  fireEvent.press(screen.getByLabelText('Boiler check, 18 December, 14:15'));
  expect(mockNavigate).toHaveBeenCalledWith('JobsTab', {
    screen: 'VisitDetails',
    initial: false,
    params: { appointmentId: 'a' },
  });
});

it('does not rank bids across different jobs or show a review action without a job', () => {
  const bids = [
    {
      id: '1',
      jobId: 'a',
      contractorName: 'Robin',
      jobTitle: 'Paint fence',
      amount: 125,
      status: 'pending',
    },
    {
      id: '2',
      jobId: 'b',
      contractorName: 'Kim',
      jobTitle: 'Install shower',
      amount: 450,
      status: 'pending',
    },
    {
      id: '3',
      contractorName: 'Alex',
      jobTitle: 'Roof repair',
      amount: 850,
      status: 'pending',
    },
  ];
  const review = jest.fn();
  const screen = render(<BidsReceived bids={bids} onReviewPress={review} />);
  expect(screen.queryByText('Best Price')).toBeNull();
  expect(screen.queryByLabelText(/Review bid from Alex/)).toBeNull();
  fireEvent.press(screen.getByLabelText(/Review bid from Kim/));
  expect(review).toHaveBeenCalledWith('2');
});

it.each(['accepted', 'rejected'])(
  'opens a %s bid as an existing record',
  (status) => {
    const cta = getPriorityCTA({
      job: { id: 'job', status: 'posted' },
      isContractor: true,
      userId: 'c',
      isOwner: false,
      bidsArray: [{ id: 'bid', contractor_id: 'c', status, amount: 132 }],
      navigation: { navigate: mockNavigate },
    } as unknown as CTAContext);
    const screen = render(<>{cta}</>);
    fireEvent.press(screen.getByLabelText('View bid'));
    expect(mockNavigate).toHaveBeenCalledWith('BidSubmission', {
      jobId: 'job',
      existingBidId: 'bid',
    });
  }
);
