import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { WelcomeFirstJobScreen } from '../auth/WelcomeFirstJobScreen';
import { JobsEmptyState } from '../jobs/JobsEmptyState';
import { LearningCardsScreen } from '../learning/LearningCardsScreen';

const mockNavigate = jest.fn();
let mockRole = 'homeowner';
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { first_name: 'Jamie', role: mockRole } }),
}));
jest.mock('../../components/shared', () => ({ MintScreenBackBar: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'homeowner';
});

it.each([
  [
    'Post my first job',
    'Main',
    { screen: 'JobsTab', params: { screen: 'JobPosting', initial: false } },
  ],
  ['Find a contractor', 'Modal', { screen: 'AISearch' }],
  ['Check a repair photo', 'Modal', { screen: 'AIAssessment' }],
  ['Explore the app first', 'Main', { screen: 'HomeTab' }],
] as const)(
  'closes onboarding and opens %s from the root navigator',
  (label, stack, target) => {
    const complete = jest.fn();
    const screen = render(<WelcomeFirstJobScreen onComplete={complete} />);
    expect(screen.getByText(/Jamie/)).toBeTruthy();
    fireEvent.press(screen.queryByLabelText(label) ?? screen.getByText(label));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(stack, target);
  }
);

it('shows Find Jobs until the contractor has a filter to clear', () => {
  const props = {
    isContractor: true,
    selectedFilter: 'all' as const,
    onClearSearch: jest.fn(),
    onAddJob: jest.fn(),
    onSortModeChange: jest.fn(),
  };
  const screen = render(<JobsEmptyState {...props} />);
  fireEvent.press(screen.getByText('Find Jobs'));
  expect(props.onAddJob).toHaveBeenCalledTimes(1);
  screen.rerender(<JobsEmptyState {...props} hasFilters />);
  fireEvent.press(screen.getByText('Clear search filters'));
  expect(props.onClearSearch).toHaveBeenCalledTimes(1);
});

it('gives each role its own instructions without disabled videos', () => {
  const screen = render(<LearningCardsScreen />);
  expect(screen.getByText('Post a repair')).toBeTruthy();
  mockRole = 'contractor';
  screen.rerender(<LearningCardsScreen />);
  expect(screen.queryByText('Post a repair')).toBeNull();
  fireEvent.press(screen.getByText('Check a payout'));
  expect(screen.getByText(/released earnings/)).toBeTruthy();
});
