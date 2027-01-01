import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { FirstPropertyPromptModal } from '../FirstPropertyPromptModal';
import { ServiceAreaPromptModal } from '../ServiceAreaPromptModal';
import { IdentitySetupPromptModal } from '../IdentitySetupPromptModal';
import { StripeConnectPromptModal } from '../StripeConnectPromptModal';
import { PushSoftAskModal } from '../PushSoftAskModal';
jest.mock('../../../design-system/theme', () => ({
  useTheme: () => ({ colorScheme: 'light' }),
}));
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

it('distinguishes payment release from bank payout and retains the payout setup link', () => {
  const view = render(
    <StripeConnectPromptModal visible onDismiss={jest.fn()} />
  );
  expect(view.getByText(/48-hour hold/)).toBeTruthy();
  expect(view.getByText(/Bank payouts take additional time/)).toBeTruthy();
  expect(view.queryByText(/escrow|the moment|as soon as/i)).toBeNull();
  fireEvent.press(view.getByLabelText('Set up payouts'));
  expect(mockNavigate).toHaveBeenCalledWith('BusinessTab', {
    screen: 'Payouts',
  });
});

it('offers payment notifications without promising escrow', () => {
  const view = render(
    <PushSoftAskModal
      visible
      permissionStatus={null}
      onAllow={jest.fn()}
      onDismiss={jest.fn()}
      onOpenSettings={jest.fn()}
    />
  );
  expect(
    view.getByText(/payment confirmations and status updates/)
  ).toBeTruthy();
  expect(view.queryByText(/escrow/i)).toBeNull();
});

it('opens the homeowner property form and releases the prompt overlay', () => {
  const dismiss = jest.fn();
  const pause = jest.fn();
  const view = render(
    <FirstPropertyPromptModal
      visible
      onDismiss={dismiss}
      onAfterNavigate={pause}
    />
  );

  fireEvent.press(view.getByLabelText('Add my property'));

  expect(mockNavigate).toHaveBeenCalledWith('Main', {
    screen: 'ProfileTab',
    params: { screen: 'AddProperty', initial: false },
  });
  expect(pause).toHaveBeenCalledTimes(1);
  expect(dismiss).not.toHaveBeenCalled();
});

it.each([
  [ServiceAreaPromptModal, 'Set up service area', 'ServiceAreas'],
  [IdentitySetupPromptModal, 'Start verification', 'ContractorVerification'],
] as const)(
  'opens the setup destination and releases the prompt overlay (%s)',
  (Component, label, screen) => {
    const dismiss = jest.fn();
    const pause = jest.fn();
    const view = render(
      <Component visible onDismiss={dismiss} onAfterNavigate={pause} />
    );
    fireEvent.press(view.getByLabelText(label));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('Main', {
      screen: 'BusinessTab',
      params: { screen, initial: false },
    });
  }
);
