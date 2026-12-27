import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { uploadPhotosToStorage } from '../PropertyAssessmentScreen/uploadPhotos';
import { triggerAIAnalysis } from '../PropertyAssessmentScreen/triggerAIAnalysis';
import { PropertyAssessmentScreen } from '../PropertyAssessmentScreen';
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'synthetic-owner' } }),
}));
jest.mock('@expo/vector-icons', () => ({ MaterialIcons: 'Icon' }));
jest.mock('../PropertyAssessmentScreen/useAssessmentLocation', () => ({
  useAssessmentLocation: () => null,
}));
jest.mock('../PropertyAssessmentScreen/uploadPhotos', () => ({
  uploadPhotosToStorage: jest.fn(),
}));
jest.mock('../PropertyAssessmentScreen/triggerAIAnalysis', () => ({
  triggerAIAnalysis: jest.fn(),
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: async () => ({ status: 'granted' }),
  launchCameraAsync: async () => ({
    canceled: false,
    assets: [{ uri: 'camera.heic' }],
  }),
}));
const navigation = { navigate: jest.fn(), goBack: jest.fn() };
const screen = () =>
  render(
    <PropertyAssessmentScreen
      navigation={navigation}
      route={{ params: { propertyId: 'synthetic-property' } }}
    />
  );
beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockImplementation(async (path: string) =>
    path.endsWith('availability')
      ? { photoChecksEnabled: true }
      : { property_type: 'house', bedrooms: 2 }
  );
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
async function completeVideo(view: ReturnType<typeof screen>) {
  fireEvent.press(view.getByLabelText('Video Walkthrough, pending'));
  const params = navigation.navigate.mock.calls[0][1];
  await act(async () => params.onComplete('saved-walkthrough'));
}
it('reopens completed property info and switches to notes without leaving the previous form open', async () => {
  const view = screen();
  await waitFor(() =>
    expect(view.getByText('1 of 3 required steps')).toBeTruthy()
  );
  fireEvent.press(view.getByLabelText('Property Information, completed'));
  expect(view.getByText('Save Property Info')).toBeTruthy();
  fireEvent.press(view.getByLabelText('Manual Notes, pending'));
  expect(view.queryByText('Save Property Info')).toBeNull();
  expect(
    view.getByPlaceholderText(
      'Add your observations, context, or notes about the property...'
    )
  ).toBeTruthy();
});
it('allows review without optional photos/notes, but completes it only after a confirmed save', async () => {
  const view = screen();
  await waitFor(() =>
    expect(view.getByText('1 of 3 required steps')).toBeTruthy()
  );
  await completeVideo(view);
  fireEvent.press(view.getByLabelText('Review & Submit, pending'));
  expect(view.getByText('2 of 3 required steps')).toBeTruthy();
  expect(view.getByLabelText('Review & Submit, in progress')).toBeTruthy();
  mockPost.mockResolvedValue({ assessment: { id: 'saved-assessment' } });
  fireEvent.press(view.getByText('Submit Assessment'));
  await waitFor(() =>
    expect(view.getByText('3 of 3 required steps')).toBeTruthy()
  );
  expect(mockPost).toHaveBeenCalledTimes(1);
});
it('does not complete review after an incomplete response and retains the form for recovery', async () => {
  const view = screen();
  await waitFor(() =>
    expect(view.getByText('1 of 3 required steps')).toBeTruthy()
  );
  await completeVideo(view);
  fireEvent.press(view.getByLabelText('Review & Submit, pending'));
  mockPost.mockResolvedValue({});
  fireEvent.press(view.getByText('Submit Assessment'));
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      expect.stringContaining('could not be confirmed')
    )
  );
  expect(view.getByText('2 of 3 required steps')).toBeTruthy();
});
it('does not overwrite typed property data when a late prefill resolves', async () => {
  let finish!: (value: unknown) => void;
  mockGet.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const view = screen();
  fireEvent.press(view.getByLabelText('Property Information, pending'));
  fireEvent.press(view.getByText('Flat'));
  fireEvent.changeText(view.getByPlaceholderText('e.g. 3'), '4');
  await act(async () => finish({ property_type: 'house', bedrooms: 2 }));
  expect(view.getByPlaceholderText('e.g. 3').props.value).toBe('4');
  expect(view.getByLabelText('Property Information, in progress')).toBeTruthy();
});

async function addPhoto(view: ReturnType<typeof screen>) {
  await waitFor(() =>
    expect(view.getByText('1 of 3 required steps')).toBeTruthy()
  );
  fireEvent.press(view.getByLabelText('Property Photos, pending'));
  const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)?.[2];
  await act(async () => {
    buttons?.[0]?.onPress?.();
  });
  expect(view.getByText('2 of 3 required steps')).toBeTruthy();
  fireEvent.press(view.getByLabelText('Review & Submit, pending'));
}

it('saves photos on their own when AI is disabled and retries against the same assessment', async () => {
  mockGet.mockImplementation(async (path: string) =>
    path.endsWith('availability')
      ? { photoChecksEnabled: false }
      : { property_type: 'house' }
  );
  mockPost
    .mockResolvedValueOnce({ assessment: { id: 'existing-id' } })
    .mockResolvedValueOnce({ attached: 1 });
  jest
    .mocked(uploadPhotosToStorage)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(['https://storage.example/1']);
  const view = screen();
  await addPhoto(view);
  expect(view.queryByText('Send for analysis')).toBeNull();
  expect(view.queryByText('AI Video Walkthrough')).toBeNull();
  fireEvent.press(view.getByText('Save without analysis'));
  await waitFor(() =>
    expect(view.getByText('Retry photo upload')).toBeTruthy()
  );
  expect(mockPost).toHaveBeenCalledWith(
    '/api/assessments',
    expect.objectContaining({
      assessment_data: expect.objectContaining({
        has_video: false,
        photo_count: 1,
      }),
    })
  );
  fireEvent.press(view.getByText('Retry photo upload'));
  await waitFor(() =>
    expect(view.getByText('3 of 3 required steps')).toBeTruthy()
  );
  expect(mockPost).toHaveBeenCalledTimes(2);
  expect(mockPost).toHaveBeenLastCalledWith(
    '/api/assessments/existing-id/images',
    { urls: ['https://storage.example/1'] }
  );
  expect(triggerAIAnalysis).not.toHaveBeenCalled();
});

it('runs photo analysis only when explicitly selected and after confirming attachment', async () => {
  mockPost
    .mockResolvedValueOnce({ assessment: { id: 'existing-id' } })
    .mockResolvedValueOnce({ attached: 1 });
  jest
    .mocked(uploadPhotosToStorage)
    .mockResolvedValueOnce(['https://storage.example/1']);
  const view = screen();
  await addPhoto(view);
  expect(triggerAIAnalysis).not.toHaveBeenCalled();
  expect(
    view.getByText(/first four saved photos.*your notes.*property type and age/)
  ).toBeTruthy();
  fireEvent.press(view.getByText('Send for analysis'));
  await waitFor(() =>
    expect(triggerAIAnalysis).toHaveBeenCalledWith('existing-id')
  );
});

it('never runs analysis if the attachment could not be confirmed', async () => {
  mockPost
    .mockResolvedValueOnce({ assessment: { id: 'existing-id' } })
    .mockResolvedValueOnce({});
  jest
    .mocked(uploadPhotosToStorage)
    .mockResolvedValueOnce(['https://storage.example/1']);
  const view = screen();
  await addPhoto(view);
  fireEvent.press(view.getByText('Send for analysis'));
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith(
      'Check assessment history',
      expect.any(String),
      expect.any(Array)
    )
  );
  expect(view.getByText('2 of 3 required steps')).toBeTruthy();
  expect(triggerAIAnalysis).not.toHaveBeenCalled();
});

it('allows opt-in photo checks independently of video availability', async () => {
  mockGet.mockImplementation(async (path: string) =>
    path.endsWith('availability')
      ? { photoChecksEnabled: true, walkthroughEnabled: false }
      : { property_type: 'house' }
  );
  const view = screen();
  await addPhoto(view);
  expect(view.queryByText('AI Video Walkthrough')).toBeNull();
  expect(view.getByText('Save without analysis')).toBeTruthy();
  expect(view.getByText('Send for analysis')).toBeTruthy();
  expect(triggerAIAnalysis).not.toHaveBeenCalled();
});
