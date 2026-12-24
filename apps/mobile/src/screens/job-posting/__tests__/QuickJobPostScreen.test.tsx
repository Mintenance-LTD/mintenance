import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import { QuickJobPostScreen } from '../QuickJobPostScreen';
import { submitQuickJob } from '../quick-job-post/submitQuickJob';

jest.mock('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000067',
}));

const mockPush = jest.fn(),
  mockInvalidate = jest.fn(),
  mockDirty = jest.fn(),
  mockLeave = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ push: mockPush }),
  useRoute: () => ({
    params: {
      propertyId: 'a',
      propertyAddress: 'Test street',
      category: 'plumbing',
      urgency: 'tomorrow',
    },
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidate }),
}));
jest.mock('../../../lib/queryClient', () => ({
  queryKeys: { jobs: { all: ['jobs'] } },
}));
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'owner' } }),
}));
jest.mock('../../../hooks/useUnsavedChanges', () => ({
  useUnsavedChanges: (dirty: boolean) => {
    mockDirty(dirty);
    return mockLeave;
  },
}));
jest.mock('../../../hooks/usePhoneVerificationGate', () => ({
  usePhoneVerificationGate: () => ({ intercept: () => false }),
}));
jest.mock('../../../components/verification/PhoneVerificationBanner', () => ({
  PhoneVerificationBanner: () => null,
}));
jest.mock('../../../components/verification/PhoneVerificationModal', () => ({
  PhoneVerificationModal: () => null,
}));
jest.mock('../components/RoomScopePicker', () => ({
  RoomScopePicker: () => null,
}));
jest.mock('../quick-job-post/submitQuickJob', () => ({
  submitQuickJob: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it('keeps a preselected category editable and protects typed text from an accidental template switch', () => {
  const screen = render(<QuickJobPostScreen />);
  expect(mockDirty).toHaveBeenLastCalledWith(false);
  expect(screen.getByLabelText('Job title').props.value).toBe('Plumbing issue');
  fireEvent.changeText(screen.getByLabelText('Job title'), 'Dripping bath tap');
  expect(mockDirty).toHaveBeenLastCalledWith(true);
  fireEvent.press(screen.getByLabelText('Repair templates'));
  fireEvent.press(screen.getByLabelText('Use Electrical Issue template'));
  expect(Alert.alert).toHaveBeenCalledWith(
    'Replace job details?',
    expect.any(String),
    expect.any(Array)
  );
  expect(screen.getByLabelText('Job title').props.value).toBe(
    'Dripping bath tap'
  );
  fireEvent.press(screen.getByText('Need more options? Use the full form'));
  expect(mockPush).toHaveBeenCalledWith('ServiceRequest', {
    propertyId: 'a',
    priority: 'medium',
    draft: {
      category: 'plumbing',
      title: 'Dripping bath tap',
      description: '',
      roomIds: [],
      timing: 'tomorrow',
    },
  });
});

it('permits retry after failure and refreshes homeowner jobs once when the retry succeeds', async () => {
  jest
    .mocked(submitQuickJob)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ ok: true, jobId: 'new-job' });
  const screen = render(<QuickJobPostScreen />);
  const post = () => fireEvent.press(screen.getByLabelText('Post job'));
  await act(async () => {
    post();
    post();
  });
  expect(submitQuickJob).toHaveBeenCalledTimes(1);
  expect(mockLeave).not.toHaveBeenCalled();
  await act(async () => {
    post();
  });
  expect(mockLeave).toHaveBeenCalledTimes(1);
  expect(mockInvalidate).toHaveBeenCalledWith({
    queryKey: ['homeownerJobs', 'owner'],
  });
  expect(submitQuickJob).toHaveBeenCalledWith(
    expect.objectContaining({
      category: 'plumbing',
      propertyId: 'a',
      urgency: 'tomorrow',
    })
  );
});
