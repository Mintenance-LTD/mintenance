import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import HelpCenterScreen from '../../screens/HelpCenterScreen';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../components/CustomerSupport', () => {
  const ReactNative = require('react-native');
  const ReactLibrary = require('react');
  return {
    CustomerSupport: ({ visible }: { visible: boolean }) =>
      visible
        ? ReactLibrary.createElement(ReactNative.Text, {}, 'Account case inbox')
        : null,
  };
});

it('opens the signed-in support case inbox from the Help Centre', () => {
  const screen = render(<HelpCenterScreen />);
  fireEvent.press(screen.getByText('My support cases'));
  expect(screen.getByText('Account case inbox')).toBeTruthy();
  expect(screen.queryByText('Call Us')).toBeNull();
});
