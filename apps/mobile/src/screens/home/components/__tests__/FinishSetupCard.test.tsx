import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { FinishSetupCard } from '../FinishSetupCard';

const mockNavigate = jest.fn();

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
    completed: 0,
    total: 1,
    fraction: 0,
    steps: [
      {
        id: 'add_property',
        title: 'Add your first property',
        description: 'So contractors know where to go',
        icon: 'home-outline',
        complete: false,
        actionKey: 'add_property',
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
