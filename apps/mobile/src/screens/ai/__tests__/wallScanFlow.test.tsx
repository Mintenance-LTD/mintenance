import React from 'react';
import { AppState, Alert } from 'react-native';
import { fireEvent, render, act } from '@testing-library/react-native';
import { AIAssessmentScreen } from '../AIAssessmentScreen';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
let mockEnabled = true;
jest.mock('../../../services/assessmentPhotos', () => ({
  usePhotoChecksEnabled: () => mockEnabled,
  PhotoCheckDisabled: class extends Error {},
}));
const mockPermission = jest.fn();
let mockFocused = true;
const mockCheck = jest.fn();
const mockDelete = jest.fn();
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockPermission(),
  requestMediaLibraryPermissionsAsync: () => mockPermission(),
  launchImageLibraryAsync: async () => ({ assets: [{ uri: 'gallery.jpg' }] }),
  launchCameraAsync: async () => ({ assets: [{ uri: 'camera.jpg' }] }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({}),
  useIsFocused: () => mockFocused,
}));
jest.mock('@tanstack/react-query', () => ({
  useMutation: () => ({ mutate: mockCheck, reset: jest.fn() }),
}));
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'resident' } }),
}));
jest.mock('../../../components/shared', () => ({ ScreenHeader: () => null }));
jest.mock('../../../components/ui/Button', () => ({
  Button: ({
    title,
    children,
    onPress,
  }: {
    title?: string;
    children?: string;
    onPress: () => void;
  }) =>
    jest
      .requireActual('react')
      .createElement(
        jest.requireActual('react-native').Text,
        { onPress },
        title || children
      ),
}));
jest.mock('../../../components/ui/Card', () => ({
  Card: jest.requireActual('react-native').View,
}));
jest.mock('../../../components/ai/BuildingAssessmentCard', () => ({
  PhotoFindings: () => null,
}));
jest.mock('../analyzeWithMintAI', () => ({ analyzeWithMintAI: jest.fn() }));
jest.mock('../photoJobDraft', () => ({ preparePhotoDraft: jest.fn() }));
jest.mock('../../../services/walkthrough/sampleSurface', () => ({
  removeTemporary: (uri: string) => mockDelete(uri),
}));
jest.mock('../../video-capture/TwoLightCheck', () => ({
  TwoLightCheck: ({
    startWithVideo,
    close,
    onAssess,
  }: {
    startWithVideo: boolean;
    close: () => void;
    onAssess: (uri: string) => void;
  }) => {
    const { Text } = jest.requireActual('react-native');
    return (
      <>
        <Text onPress={close}>Cancel</Text>
        <Text onPress={() => onAssess('selected.jpg')}>
          {startWithVideo ? 'Send still' : 'Send first'}
        </Text>
      </>
    );
  },
}));
beforeEach(() => {
  jest.clearAllMocks();
  mockEnabled = true;
  mockFocused = true;
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    value: 'active',
  });
  mockPermission.mockResolvedValue({ status: 'granted' });
});
it('asks before opening the camera, then submits only the expressly selected still', async () => {
  const view = render(<AIAssessmentScreen />);
  expect(mockPermission).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.press(view.getByText('Scan a wall'));
  });
  expect(mockPermission).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByText('Cancel'));
  expect(mockCheck).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.press(view.getByText('Scan a wall'));
  });
  fireEvent.press(view.getByText('Send still'));
  expect(mockCheck).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('Send for analysis'));
  expect(mockCheck.mock.calls).toEqual([['selected.jpg']]);
  expect(mockDelete).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('Choose Different Photo'));
  expect(mockDelete).toHaveBeenCalledWith('selected.jpg');
  view.unmount();
});
it('ignores a camera permission reply after leaving and returning to the screen', async () => {
  let allow!: () => void;
  mockPermission.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        allow = () => resolve({ status: 'granted' });
      })
  );
  const view = render(<AIAssessmentScreen />);
  fireEvent.press(view.getByText('Scan a wall'));
  mockFocused = false;
  view.rerender(<AIAssessmentScreen />);
  mockFocused = true;
  view.rerender(<AIAssessmentScreen />);
  await act(async () => allow());
  expect(view.queryByText('Send still')).toBeNull();
  await act(async () => {
    fireEvent.press(view.getByText('Scan a wall'));
  });
  expect(view.getByText('Send still')).toBeTruthy();
  view.unmount();
});

it('leaves the photo picker available if camera access is refused', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const view = render(<AIAssessmentScreen />);
  try {
    mockPermission.mockResolvedValueOnce({ status: 'denied' });
    await act(async () => {
      fireEvent.press(view.getByText('Scan a wall'));
    });
    expect(view.queryByText('Send still')).toBeNull();
    expect(view.getByText('Gallery')).toBeTruthy();
    expect(mockCheck).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalled();
  } finally {
    alert.mockRestore();
    view.unmount();
  }
});

it.each([
  ['Gallery', 'gallery.jpg'],
  ['Take Photo', 'camera.jpg'],
])('requires permission after preview for %s', async (button, uri) => {
  const view = render(<AIAssessmentScreen />);
  await act(async () => {
    fireEvent.press(view.getByText(button));
  });
  expect(view.getByText(/OpenAI/)).toBeTruthy();
  fireEvent.press(view.getByText('Choose Different Photo'));
  expect(mockCheck).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.press(view.getByText(button));
  });
  fireEvent.press(view.getByText('Send for analysis'));
  expect(mockCheck.mock.calls).toEqual([[uri]]);
  view.unmount();
});

it('can take another photo after the native picker rejects', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockPermission.mockRejectedValueOnce(new Error('Camera unavailable'));
  const view = render(<AIAssessmentScreen />);
  await act(async () => {
    fireEvent.press(view.getByText('Take Photo'));
  });
  expect(alert).toHaveBeenCalledWith('Photo unavailable', expect.any(String));
  await act(async () => {
    fireEvent.press(view.getByText('Take Photo'));
  });
  expect(view.getByText('Send for analysis')).toBeTruthy();
  expect(mockCheck).not.toHaveBeenCalled();
  alert.mockRestore();
});

it('offers a job draft without an unusable send action when AI is disabled', async () => {
  mockEnabled = false;
  const view = render(<AIAssessmentScreen />);
  expect(view.getByText(/AI checks are not enabled/)).toBeTruthy();
  await act(async () => {
    fireEvent.press(view.getByText('Gallery'));
  });
  expect(view.queryByText('Send for analysis')).toBeNull();
  expect(view.getByText('Continue without analysis')).toBeTruthy();
  expect(mockCheck).not.toHaveBeenCalled();
});
