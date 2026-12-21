import React from 'react';
import { Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { FinishSetupCard } from '../FinishSetupCard';

const mockNavigate = jest.fn();
let mockAction = 'add_property';
const mockRefresh = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../../../services/NotificationService', () => ({
  NotificationService: {},
}));
jest.mock('../../../../hooks/useOnboardingProgress', () => ({
  useOnboardingProgress: () => ({
    shouldShow: true,
    refresh: mockRefresh,
    completed: 0,
    total: 1,
    fraction: 0,
    steps: [
      {
        id: 'add_property',
        title:
          mockAction === 'enable_push'
            ? 'Turn on notifications'
            : 'Add your first property',
        description: 'So contractors know where to go',
        icon: 'home-outline',
        complete: false,
        actionKey: mockAction,
      },
    ],
  }),
}));

it('opens the property form from the homeowner setup checklist', () => {
  const view = render(<FinishSetupCard />);

  fireEvent.press(view.getByLabelText(/^Add your first property\./));

  expect(mockNavigate).toHaveBeenCalledWith('ProfileTab', {
    screen: 'AddProperty',
    initial: false,
  });
});

it('opens Settings when the OS blocks further notification requests', async () => {
  mockAction = 'enable_push';
  const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce({
    status: 'denied',
    canAskAgain: false,
  } as Notifications.NotificationPermissionsStatus);
  try {
    const view = render(<FinishSetupCard />);
    fireEvent.press(view.getByLabelText(/^Turn on notifications\./));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  } finally {
    mockAction = 'add_property';
    open.mockRestore();
  }
});
