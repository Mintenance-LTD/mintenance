import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { QuickJobModal } from '../QuickJobModal';
import { submitQuickJob } from '../quick-job-post/submitQuickJob';
import { JobService } from '../../../services/JobService';

const mockNavigate = jest.fn();
const mockRetry = jest.fn();
const property = {
  id: '8b3dc0fb-d35e-46a6-a3bd-34a7218e7073',
  property_name: 'Flat',
  address: '12 Test Street',
};
let mockQuery: Record<string, unknown>;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => mockQuery }));
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'owner' } }),
}));
jest.mock('../../../utils/mobileApiClient', () => ({ mobileApiClient: {} }));
jest.mock('../../../services/JobService', () => ({
  JobService: { createJob: jest.fn(async () => ({ id: 'new-job' })) },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));

const close = jest.fn();
const continueDraft = jest.fn();
const form = <QuickJobModal visible onClose={close} onSearch={continueDraft} />;
beforeEach(() => {
  jest.clearAllMocks();
  mockQuery = { data: [property] };
});

it('separates a failed property query from loading and an empty list', () => {
  mockQuery = { isLoading: true };
  const screen = render(form);
  expect(screen.queryByText('No properties yet')).toBeNull();
  mockQuery = { isError: true, refetch: mockRetry };
  screen.rerender(React.cloneElement(form));
  fireEvent.press(screen.getByText('Retry'));
  expect(mockRetry).toHaveBeenCalledTimes(1);
  mockQuery = { data: [] };
  screen.rerender(React.cloneElement(form));
  fireEvent.press(screen.getByLabelText('Add a property'));
  expect(close).toHaveBeenCalled();
  expect(mockNavigate).toHaveBeenCalledWith('Main', {
    screen: 'ProfileTab',
    params: { screen: 'AddProperty', initial: false },
  });
});

it('advances through property, timing and category without posting, then clears the selection', () => {
  const screen = render(form);
  const next = () => screen.getByLabelText('Continue to job details');
  expect(next()).toBeDisabled();
  fireEvent.press(screen.getByText('Flat'));
  fireEvent.press(screen.getByLabelText('Tomorrow'));
  fireEvent.press(screen.getByLabelText('Plumbing'));
  fireEvent.press(next());
  expect(continueDraft).toHaveBeenCalledWith({
    propertyId: property.id,
    propertyName: 'Flat',
    propertyAddress: property.address,
    category: 'plumbing',
    urgency: 'tomorrow',
  });
  expect(JobService.createJob).not.toHaveBeenCalled();
  expect(next()).toBeDisabled();
  expect(close).toHaveBeenCalled();
});

it('disables continuation after the selected property is removed', () => {
  const screen = render(form);
  fireEvent.press(screen.getByText('Flat'));
  fireEvent.press(screen.getByLabelText('Flexible'));
  fireEvent.press(screen.getByLabelText('Painting'));
  mockQuery = { data: [] };
  screen.rerender(React.cloneElement(form));
  expect(screen.getByLabelText('Continue to job details')).toBeDisabled();
});

it('keeps the chosen timing in the submitted text without padding or changing the selected property', async () => {
  const result = await submitQuickJob({
    title: 'Fix kitchen tap',
    description: 'Leaks at the base',
    urgency: 'tomorrow',
    category: 'plumbing',
    homeownerId: 'owner',
    propertyId: property.id,
    propertyAddress: property.address,
  });
  expect(result).toEqual({ ok: true, jobId: 'new-job' });
  expect(JobService.createJob).toHaveBeenCalledWith(
    expect.objectContaining({
      description: expect.stringMatching(
        /^Leaks at the base\s+Requested for tomorrow\.$/
      ),
      property_id: property.id,
      urgency: 'medium',
    })
  );
});
