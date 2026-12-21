import React from 'react';
import { AppState, Alert } from 'react-native';
import { fireEvent, render, act } from '@testing-library/react-native';
import { AIAssessmentScreen } from '../AIAssessmentScreen';
const mockPermission = jest.fn();
const mockCheck = jest.fn();
const mockDelete = jest.fn();
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockPermission(),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({}),
  useIsFocused: () => true,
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
    require('react').createElement(
      require('react-native').Text,
      { onPress },
      title || children
    ),
}));
jest.mock('../../../components/ui/Card', () => ({
  Card: require('react-native').View,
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
    const { Text } = require('react-native');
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
  expect(mockCheck.mock.calls).toEqual([['selected.jpg']]);
  expect(mockDelete).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('Choose Different Photo'));
  expect(mockDelete).toHaveBeenCalledWith('selected.jpg');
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
