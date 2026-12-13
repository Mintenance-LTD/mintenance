import React from 'react';
import { render } from '@testing-library/react-native';
import { OnboardingGateStack } from '../OnboardingGateStack';

const mockIntro = { ready: true, shouldShow: true };
const mockPush = { shouldShow: true };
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

it('waits for onboarding and allows only one optional prompt until the next sign-in', () => {
  mockIntro.ready = false;
  const screen = render(<OnboardingGateStack key='a' />);
  expect(screen.toJSON()).toBeNull();
  mockIntro.ready = true;
  screen.rerender(<OnboardingGateStack key='a' />);
  expect(screen.toJSON()).toBe('OnboardingModal');
  mockIntro.shouldShow = false;
  screen.rerender(<OnboardingGateStack key='a' />);
  expect(screen.toJSON()).toBeNull();
  screen.rerender(<OnboardingGateStack key='b' />);
  expect(screen.toJSON()).toBe('PushSoftAskModal');
  mockPush.shouldShow = false;
  screen.rerender(<OnboardingGateStack key='b' />);
  expect(screen.toJSON()).toBeNull();
});
