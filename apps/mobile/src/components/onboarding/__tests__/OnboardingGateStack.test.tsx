import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { OnboardingGateStack } from '../OnboardingGateStack';

const mockIntro = { ready: true, shouldShow: true, dismiss: jest.fn() };
const mockPush = { shouldShow: true, dismiss: jest.fn() };
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'test', role: 'homeowner' } }),
}));
jest.mock('../../../hooks/useOnboardingAudience', () => ({
  useOnboardingAudience: () => ({ ready: true, audience: 'homeowner' }),
}));
jest.mock('../../../hooks/useOnboardingGate', () => ({
  useOnboardingGate: () => mockIntro,
}));
jest.mock('../../../hooks/usePushSoftAskGate', () => ({
  usePushSoftAskGate: () => mockPush,
}));
jest.mock('../../../hooks/useFirstPropertyGate', () => ({
  useFirstPropertyGate: () => ({ shouldShow: true }),
}));
jest.mock('../../../hooks/useLocationSoftAskGate', () => ({
  useLocationSoftAskGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useServiceAreaGate', () => ({
  useServiceAreaGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useIdentitySetupGate', () => ({
  useIdentitySetupGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useBackgroundCheckGate', () => ({
  useBackgroundCheckGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useSelfieCaptureGate', () => ({
  useSelfieCaptureGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useStripeConnectPromptGate', () => ({
  useStripeConnectPromptGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useAlwaysLocationSoftAskGate', () => ({
  useAlwaysLocationSoftAskGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useHomeownerSetupGate', () => ({
  useHomeownerSetupGate: () => ({ shouldShow: false }),
}));
jest.mock('../../../hooks/useWelcomeFirstJobGate', () => ({
  useWelcomeFirstJobGate: () => ({ shouldShow: false }),
}));
jest.mock('../OnboardingModal', () => ({
  OnboardingModal: ({ visible }: { visible: boolean }) =>
    visible ? 'OnboardingModal' : null,
}));
jest.mock('../PushSoftAskModal', () => ({
  PushSoftAskModal: ({ visible }: { visible: boolean }) =>
    visible ? 'PushSoftAskModal' : null,
}));
jest.mock('../FirstPropertyPromptModal', () => ({
  FirstPropertyPromptModal: ({ visible }: { visible: boolean }) =>
    visible ? 'FirstPropertyPromptModal' : null,
}));
jest.mock('../LocationSoftAskModal', () => ({
  LocationSoftAskModal: () => null,
}));
jest.mock('../ServiceAreaPromptModal', () => ({
  ServiceAreaPromptModal: () => null,
}));
jest.mock('../IdentitySetupPromptModal', () => ({
  IdentitySetupPromptModal: () => null,
}));
jest.mock('../BackgroundCheckPromptModal', () => ({
  BackgroundCheckPromptModal: () => null,
}));
jest.mock('../SelfieCapturePromptModal', () => ({
  SelfieCapturePromptModal: () => null,
}));
jest.mock('../StripeConnectPromptModal', () => ({
  StripeConnectPromptModal: () => null,
}));
jest.mock('../AlwaysLocationSoftAskModal', () => ({
  AlwaysLocationSoftAskModal: () => null,
}));
jest.mock('../HomeownerSetupModal', () => ({
  HomeownerSetupModal: () => null,
}));
jest.mock('../WelcomeFirstJobModal', () => ({
  WelcomeFirstJobModal: () => null,
}));

it('opens only after an explicit tap and keeps later permission checks off screen', () => {
  mockIntro.ready = false;
  const screen = render(<OnboardingGateStack key='a' />);
  expect(screen.toJSON()).toBeNull();
  mockIntro.ready = true;
  screen.rerender(<OnboardingGateStack key='a' />);
  expect(screen.getByText('Take a quick tour')).toBeTruthy();
  expect(screen.queryByLabelText('Review job notifications')).toBeNull();
  fireEvent.press(screen.getByLabelText('Take a quick tour'));
  expect(screen.toJSON()).toBe('OnboardingModal');
  mockIntro.shouldShow = false;
  screen.rerender(<OnboardingGateStack key='a' />);
  expect(screen.toJSON()).toBeNull();
  screen.unmount();
  const next = render(<OnboardingGateStack key='b' />);
  expect(next.getByText('Review job notifications')).toBeTruthy();
  fireEvent.press(next.getByLabelText('Review job notifications'));
  expect(next.toJSON()).toBe('PushSoftAskModal');
  mockPush.shouldShow = false;
  next.rerender(<OnboardingGateStack key='b' />);
  expect(next.toJSON()).toBeNull();
});

it('lets a homeowner dismiss a suggestion without opening a permission sheet', () => {
  mockIntro.ready = true;
  mockIntro.shouldShow = false;
  mockPush.shouldShow = true;
  const screen = render(<OnboardingGateStack />);
  fireEvent.press(
    screen.getByLabelText('Dismiss suggestion, Review job notifications')
  );
  expect(mockPush.dismiss).toHaveBeenCalledTimes(1);
  expect(mockIntro.dismiss).not.toHaveBeenCalled();
  expect(screen.toJSON()).toBeNull();
});
