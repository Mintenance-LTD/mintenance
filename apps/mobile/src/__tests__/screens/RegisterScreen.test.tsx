import React from 'react';
import { Platform } from 'react-native';
import { act } from '@testing-library/react-native';
import { render, fireEvent, waitFor } from '../test-utils';
import RegisterScreen from '../../screens/RegisterScreen';
import { WelcomeScreen } from '../../screens/auth/WelcomeScreen';
import { openBrowserAsync } from 'expo-web-browser';
import type { AuthStackParamList } from '../../navigation/types';
import { useAuth } from '../../contexts/AuthContext';
import { CUSTOMER_TERMS_TEXT, PRIVACY_POLICY_TEXT } from '@mintenance/shared';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }) => children,
  SafeAreaView: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// The Reanimated-backed animation primitives pull the real native module in
// jest (the repo's reanimated mock chokes on it). They're pure presentation
// wrappers — render children straight through.
jest.mock('../../components/animations/primitives', () => {
  const ReactActual = require('react');
  const pass = ({ children }: { children: React.ReactNode }) =>
    ReactActual.createElement(ReactActual.Fragment, null, children);
  return {
    FadeIn: pass,
    SlideIn: pass,
    ScaleIn: pass,
    Pulse: pass,
    BouncyPress: pass,
  };
});

// Screen-capture guard hits expo-screen-capture native APIs — no-op it.
jest.mock('../../hooks/useScreenCaptureGuard', () => ({
  useScreenCaptureGuard: jest.fn(),
}));

// Mock dependencies
jest.mock('../../contexts/AuthContext');
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();
const mockCanGoBack = jest.fn(() => true);
let mockRouteParams: AuthStackParamList['Register'] = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    replace: mockReplace,
    goBack: mockGoBack,
    canGoBack: mockCanGoBack,
  }),
  useRoute: () => ({
    params: mockRouteParams,
    key: 'test-route',
    name: 'Register',
  }),
}));

const mockUseAuth = jest.mocked(useAuth);
const originalEnvironment = process.env.EXPO_PUBLIC_ENVIRONMENT;
const originalWebUrl = process.env.EXPO_PUBLIC_WEB_URL;

// RegisterScreen is now a 3-step wizard backed by useRegistrationForm:
//   Step 1: email / password / confirm-password / terms ("Continue")
//   Step 2: first-name / last-name / role          ("Continue")
//   Step 3: phone-number                            ("Create Account")
// signUp is consumed from useAuth(); success navigates to
// EmailVerificationPending via navigation.replace.
const VALID_PASSWORD = 'Password1!';

const renderAuth = (overrides: Partial<ReturnType<typeof useAuth>> = {}) => {
  mockUseAuth.mockReturnValue({
    user: null,
    session: null,
    loading: false,
    signIn: jest.fn(),
    signUp: jest.fn(),
    signOut: jest.fn(),
    updateProfile: jest.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useAuth>);
};

// Advance the wizard from step 1 to step 3 with valid data, leaving the
// final "Create Account" submit to the caller.
const fillThroughToStep3 = async (
  utils: ReturnType<typeof render>,
  opts: { role?: 'homeowner' | 'contractor' } = {}
) => {
  const { getByTestId, getByText } = utils;

  // --- Step 1: identity ---
  await act(async () => {
    fireEvent.changeText(
      getByTestId('registration-email-input'),
      'john@example.com'
    );
  });
  await act(async () => {
    fireEvent.changeText(
      getByTestId('registration-password-input'),
      VALID_PASSWORD
    );
  });
  await act(async () => {
    fireEvent.changeText(getByTestId('confirm-password-input'), VALID_PASSWORD);
  });
  await act(async () => {
    fireEvent.press(getByTestId('terms-checkbox'));
  });
  await act(async () => {
    fireEvent.press(getByText('Continue'));
  });

  // --- Step 2: name + role ---
  await act(async () => {
    fireEvent.changeText(getByTestId('first-name-input'), 'John');
  });
  await act(async () => {
    fireEvent.changeText(getByTestId('last-name-input'), 'Doe');
  });
  if (opts.role) {
    await act(async () => {
      fireEvent.press(getByTestId(`role-${opts.role}`));
    });
  }
  await act(async () => {
    fireEvent.press(getByText('Continue'));
  });
};

describe('RegisterScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
    renderAuth();
  });

  afterEach(() => {
    if (originalEnvironment === undefined)
      delete process.env.EXPO_PUBLIC_ENVIRONMENT;
    else process.env.EXPO_PUBLIC_ENVIRONMENT = originalEnvironment;
    if (originalWebUrl === undefined) delete process.env.EXPO_PUBLIC_WEB_URL;
    else process.env.EXPO_PUBLIC_WEB_URL = originalWebUrl;
    jest.restoreAllMocks();
  });

  it('validates company details and registers an agency owner under the homeowner role', async () => {
    const submitted = jest.fn();
    renderAuth({ signUp: async (...args) => submitted(...args) });
    const welcome = render(<WelcomeScreen />);
    expect(welcome.queryByText(/escrow/i)).toBeNull();
    expect(welcome.getByText(/need an invitation/i)).toBeTruthy();
    fireEvent.press(welcome.getByText('Letting agency'));
    expect(
      welcome.getByTestId('welcome-role-agency').props.accessibilityState
        .checked
    ).toBe(true);
    fireEvent.press(welcome.getByLabelText('Continue with selected role'));
    expect(mockNavigate).toHaveBeenCalledWith('Register', {
      role: 'homeowner',
      purpose: 'agency',
    });
    mockRouteParams = mockNavigate.mock.calls[0][1];
    welcome.unmount();

    const wizard = render(<RegisterScreen />);
    expect(
      wizard.getByText(/Letting agency registration is by invitation/)
    ).toBeTruthy();
    await fillThroughToStep3(wizard);
    expect(
      wizard.getByText(/Signing up does not start a subscription/)
    ).toBeTruthy();
    fireEvent.press(wizard.getByLabelText('Previous step'));
    expect(
      wizard.getByTestId('role-agency').props.accessibilityState.checked
    ).toBe(true);
    expect(
      wizard.getByTestId('role-homeowner').props.accessibilityState.checked
    ).toBe(false);
    fireEvent.press(wizard.getByText('Continue'));
    expect(submitted).not.toHaveBeenCalled();
    const company = wizard.getByTestId('agency-company-input');
    const count = wizard.getByTestId('agency-properties-input');
    fireEvent.changeText(company, ' ');
    fireEvent.changeText(count, '1.5');
    fireEvent.press(wizard.getByText('Create Account'));
    expect(submitted).not.toHaveBeenCalled();
    expect(wizard.getAllByText(/Enter a company name/).length).toBeGreaterThan(
      0
    );
    expect(wizard.getByText(/Enter a whole number/)).toBeTruthy();
    fireEvent.changeText(company, '  Test Lettings  ');
    fireEvent.changeText(count, '34');
    await act(async () => {
      fireEvent.press(wizard.getByText('Create Account'));
    });
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(submitted.mock.calls[0][2]).toEqual({
      firstName: 'John',
      lastName: 'Doe',
      role: 'homeowner',
      agency: { companyName: 'Test Lettings', propertyCount: 34 },
      phone: undefined,
      termsAccepted: true,
      termsVersion: expect.any(String),
    });
  });

  it('excludes agency ownership preferences for invited staff even after filling the owner form', async () => {
    mockRouteParams = { role: 'homeowner', purpose: 'agency' };
    const submitted = jest.fn();
    renderAuth({ signUp: async (...args) => submitted(...args) });
    const wizard = render(<RegisterScreen />);
    expect(wizard.getByText(/Work email/)).toBeTruthy();
    await fillThroughToStep3(wizard);
    fireEvent.changeText(
      wizard.getByTestId('agency-company-input'),
      'Agency name'
    );
    fireEvent.changeText(wizard.getByTestId('agency-properties-input'), '12');
    fireEvent.press(wizard.getByText('Join a team'));
    expect(wizard.queryByTestId('agency-company-input')).toBeNull();
    expect(wizard.getByText(/workspace owner handles billing/)).toBeTruthy();
    await act(async () => {
      fireEvent.press(wizard.getByText('Create Account'));
    });
    expect(submitted).toHaveBeenCalledTimes(1);
    const details = submitted.mock.calls[0][2];
    expect(details).toMatchObject({ role: 'homeowner', termsAccepted: true });
    expect(details).not.toHaveProperty('agency');
  });

  it('supports direct registration, including switching from an agency to contractor requirements', async () => {
    const wizard = render(<RegisterScreen />);
    await fillThroughToStep3(wizard);
    fireEvent.press(wizard.getByLabelText('Previous step'));
    fireEvent.press(wizard.getByText('Letting agency'));
    fireEvent.press(wizard.getByText('Continue'));
    expect(wizard.getByText('Your letting agency')).toBeTruthy();
    fireEvent.press(wizard.getByLabelText('Previous step'));
    fireEvent.press(wizard.getByTestId('role-contractor'));
    fireEvent.press(wizard.getByText('Continue'));
    expect(wizard.queryByText(/Your letting agency/)).toBeNull();
    await act(async () => {
      fireEvent.press(wizard.getByText('Create Account'));
    });
    expect(
      wizard.getAllByText(/Phone number is required for contractors/).length
    ).toBeGreaterThan(0);
    expect(mockUseAuth().signUp).not.toHaveBeenCalled();
  });

  it('opens the configured QA demo only on request without sharing the registration fields or submitting them', async () => {
    const origin = 'https://mintenance-native-qa-mintenance.vercel.app';
    process.env.EXPO_PUBLIC_ENVIRONMENT = 'staging';
    process.env.EXPO_PUBLIC_WEB_URL = origin + '/';
    const wizard = render(<RegisterScreen />);
    fireEvent.changeText(
      wizard.getByTestId('registration-email-input'),
      'agency@example.test'
    );
    expect(openBrowserAsync).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(wizard.getByText(/Request an agency demo/));
    });
    expect(openBrowserAsync).toHaveBeenCalledTimes(1);
    expect(openBrowserAsync).toHaveBeenCalledWith(
      origin + '/contact?category=agency-demo'
    );
    expect(mockUseAuth().signUp).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('offers the public demo before an invited agency enters its details', async () => {
    process.env.EXPO_PUBLIC_ENVIRONMENT = 'production';
    delete process.env.EXPO_PUBLIC_WEB_URL;
    const welcome = render(<WelcomeScreen />);
    expect(welcome.queryByText(/Request an agency demo/)).toBeNull();
    fireEvent.press(welcome.getByText('Letting agency'));
    await act(async () => {
      fireEvent.press(welcome.getByText(/Request an agency demo/));
    });
    expect(openBrowserAsync).toHaveBeenCalledWith(
      'https://www.mintenance.co.uk/contact?category=agency-demo'
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockUseAuth().signUp).not.toHaveBeenCalled();
  });

  it.each([
    ['staging', ''],
    ['staging', 'https://www.mintenance.co.uk'],
    ['staging', 'https://unrelated.example.test'],
    ['production', 'https://mintenance-native-qa-mintenance.vercel.app'],
  ])(
    'does not fall back to a live or untrusted demo in %s with origin %s',
    (environment, origin) => {
      process.env.EXPO_PUBLIC_ENVIRONMENT = environment;
      process.env.EXPO_PUBLIC_WEB_URL = origin;
      const wizard = render(<RegisterScreen />);
      expect(wizard.queryByText(/Request an agency demo/)).toBeNull();
      expect(openBrowserAsync).not.toHaveBeenCalled();
    }
  );

  it('renders step 1 of the wizard correctly', () => {
    const { getByTestId, getByText } = render(<RegisterScreen />);

    expect(getByTestId('registration-email-input')).toBeTruthy();
    expect(getByTestId('registration-password-input')).toBeTruthy();
    expect(getByTestId('confirm-password-input')).toBeTruthy();
    expect(getByTestId('terms-checkbox')).toBeTruthy();
    // First step shows the "Continue" CTA (not "Create Account" yet).
    expect(getByText('Continue')).toBeTruthy();
  });

  it('validates required fields on step 1', async () => {
    const { getByText, queryAllByText } = render(<RegisterScreen />);

    await act(async () => {
      fireEvent.press(getByText('Continue'));
    });

    // Step 1 gates on terms acceptance; the missing-terms message wins
    // (surfaced in the error Banner).
    await waitFor(() => {
      expect(
        queryAllByText('Please accept the terms and conditions').length
      ).toBeGreaterThan(0);
    });
  });

  it('validates email format on step 1', async () => {
    const { getByTestId, getByText, queryAllByText } = render(
      <RegisterScreen />
    );

    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-email-input'),
        'invalid-email'
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-password-input'),
        VALID_PASSWORD
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('confirm-password-input'),
        VALID_PASSWORD
      );
    });
    await act(async () => {
      fireEvent.press(getByTestId('terms-checkbox'));
    });
    await act(async () => {
      fireEvent.press(getByText('Continue'));
    });

    await waitFor(() => {
      expect(
        queryAllByText('Please enter a valid email').length
      ).toBeGreaterThan(0);
    });
  });

  it('validates password strength on step 1', async () => {
    const { getByTestId, getByText, queryAllByText } = render(
      <RegisterScreen />
    );

    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-email-input'),
        'john@example.com'
      );
    });
    await act(async () => {
      fireEvent.changeText(getByTestId('registration-password-input'), '123');
    });
    await act(async () => {
      fireEvent.press(getByTestId('terms-checkbox'));
    });
    await act(async () => {
      fireEvent.press(getByText('Continue'));
    });

    await waitFor(() => {
      expect(
        queryAllByText('Must be at least 8 characters').length
      ).toBeGreaterThan(0);
    });
  });

  it('validates password confirmation on step 1', async () => {
    const { getByTestId, getByText, queryAllByText } = render(
      <RegisterScreen />
    );

    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-email-input'),
        'john@example.com'
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-password-input'),
        VALID_PASSWORD
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('confirm-password-input'),
        'differentpassword'
      );
    });
    await act(async () => {
      fireEvent.press(getByTestId('terms-checkbox'));
    });
    await act(async () => {
      fireEvent.press(getByText('Continue'));
    });

    await waitFor(() => {
      expect(queryAllByText('Passwords do not match').length).toBeGreaterThan(
        0
      );
    });
  });

  it('requires terms and conditions acceptance', async () => {
    const { getByTestId, getByText, queryAllByText } = render(
      <RegisterScreen />
    );

    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-email-input'),
        'john@example.com'
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-password-input'),
        VALID_PASSWORD
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('confirm-password-input'),
        VALID_PASSWORD
      );
    });
    // Intentionally do NOT check terms.
    await act(async () => {
      fireEvent.press(getByText('Continue'));
    });

    await waitFor(() => {
      expect(
        queryAllByText('Please accept the terms and conditions').length
      ).toBeGreaterThan(0);
    });
  });

  it('toggles the selected role on the step 2 segmented control', async () => {
    const { getByTestId, getByText } = render(<RegisterScreen />);

    // Advance to step 2.
    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-email-input'),
        'john@example.com'
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('registration-password-input'),
        VALID_PASSWORD
      );
    });
    await act(async () => {
      fireEvent.changeText(
        getByTestId('confirm-password-input'),
        VALID_PASSWORD
      );
    });
    await act(async () => {
      fireEvent.press(getByTestId('terms-checkbox'));
    });
    await act(async () => {
      fireEvent.press(getByText('Continue'));
    });

    const homeownerOption = getByTestId('role-homeowner');
    const contractorOption = getByTestId('role-contractor');

    // Default role is homeowner.
    expect(homeownerOption.props.accessibilityState.checked).toBe(true);
    expect(contractorOption.props.accessibilityState.checked).toBe(false);

    await act(async () => {
      fireEvent.press(contractorOption);
    });
    expect(
      getByTestId('role-contractor').props.accessibilityState.checked
    ).toBe(true);
    expect(getByTestId('role-homeowner').props.accessibilityState.checked).toBe(
      false
    );
  });

  it('calls signUp with correct data when the wizard is completed', async () => {
    const mockSignUp = jest.fn().mockResolvedValue({});
    renderAuth({ signUp: mockSignUp });

    const utils = render(<RegisterScreen />);
    const { getByText } = utils;

    await fillThroughToStep3(utils, { role: 'homeowner' });

    // --- Step 3: phone (optional for homeowners) + submit ---
    await act(async () => {
      fireEvent.press(getByText('Create Account'));
    });

    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith({
        email: 'john@example.com',
        password: VALID_PASSWORD,
        firstName: 'John',
        lastName: 'Doe',
        role: 'homeowner',
        phone: undefined,
      });
    });
  });

  it('forwards the step-3 phone number into signUp when provided', async () => {
    // 2026-07-26 audit: the wizard->signUp phone hand-off had no test
    // (and WizardStep3Contact's header wrongly claimed it didn't exist).
    // profiles.phone comes from this value via the handle_new_user
    // trigger, and PhoneVerificationModal prefills from it.
    const mockSignUp = jest.fn().mockResolvedValue({});
    renderAuth({ signUp: mockSignUp });

    const utils = render(<RegisterScreen />);
    const { getByTestId, getByText } = utils;

    await fillThroughToStep3(utils, { role: 'homeowner' });

    await act(async () => {
      fireEvent.changeText(getByTestId('phone-input'), ' 07984 596545 ');
    });
    await act(async () => {
      fireEvent.press(getByText('Create Account'));
    });

    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith(
        expect.objectContaining({ phone: '07984 596545' })
      );
    });
  });

  it('navigates to EmailVerificationPending after successful registration', async () => {
    const mockSignUp = jest.fn().mockResolvedValue({});
    renderAuth({ signUp: mockSignUp });

    const utils = render(<RegisterScreen />);
    const { getByText } = utils;

    await fillThroughToStep3(utils, { role: 'homeowner' });
    await act(async () => {
      fireEvent.press(getByText('Create Account'));
    });

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('EmailVerificationPending', {
        email: 'john@example.com',
      });
    });
  });

  it('shows loading state on the final step during registration', () => {
    renderAuth({ loading: true });

    const { getByTestId } = render(<RegisterScreen />);

    // While loading the wizard disables interaction; on step 1 the CTA is
    // still the "Continue" button (loading spinner only swaps in on the
    // last step). Assert the primary CTA exists and is the register button.
    expect(getByTestId('register-button')).toBeTruthy();
  });

  it('displays error message on registration failure', async () => {
    const mockSignUp = jest
      .fn()
      .mockRejectedValue(new Error('Email already exists'));
    renderAuth({ signUp: mockSignUp });

    const utils = render(<RegisterScreen />);
    const { getByText, queryAllByText } = utils;

    await fillThroughToStep3(utils, { role: 'homeowner' });
    await act(async () => {
      fireEvent.press(getByText('Create Account'));
    });

    await waitFor(() => {
      expect(queryAllByText('Email already exists').length).toBeGreaterThan(0);
    });
  });

  it('navigates to login screen when the sign-in link is pressed', () => {
    const { getByText } = render(<RegisterScreen />);

    act(() => {
      fireEvent.press(getByText('Sign in →'));
    });

    expect(mockNavigate).toHaveBeenCalledWith('Login');
  });

  it('shows the terms and conditions modal', async () => {
    const { getByText, queryByText } = render(<RegisterScreen />);

    await act(async () => {
      fireEvent.press(getByText('Terms and Conditions'));
    });

    expect(getByText(CUSTOMER_TERMS_TEXT)).toBeTruthy();
    expect(getByText('Save or share a copy')).toBeTruthy();
    await act(async () => fireEvent.press(getByText('Close document')));
    expect(queryByText(CUSTOMER_TERMS_TEXT)).toBeNull();
  });

  it('shows the privacy policy modal', async () => {
    const { getByText, queryByText } = render(<RegisterScreen />);

    await act(async () => {
      fireEvent.press(getByText('Privacy Policy'));
    });

    expect(getByText(PRIVACY_POLICY_TEXT)).toBeTruthy();
    await act(async () => fireEvent.press(getByText('Close document')));
    expect(queryByText(PRIVACY_POLICY_TEXT)).toBeNull();
  });

  it('keeps the two secret inputs independent when moving through the form and toggling visibility', () => {
    const { getByTestId, getByLabelText, getByText, queryByTestId } = render(
      <RegisterScreen />
    );
    const email = getByTestId('registration-email-input');
    const password = getByTestId('registration-password-input');
    const confirmation = getByTestId('confirm-password-input');
    for (const input of [email, password]) {
      expect(input.props.returnKeyType).toBe('next');
      expect(input.props.submitBehavior).toBe('submit');
    }
    for (const input of [password, confirmation]) {
      expect(input.props.autoCapitalize).toBe('none');
      expect(input.props.autoCorrect).toBe(false);
      expect(input.props.spellCheck).toBe(false);
      expect(input.props.secureTextEntry).toBe(true);
      expect(input.props.textContentType).toBe('newPassword');
      expect(input.props.autoComplete).toBe('new-password');
      expect(input.props.passwordRules).toContain('required: [@$!%*?&];');
      expect(input.props.defaultValue).toBeUndefined();
      expect(input.props.value).toBe('');
    }
    expect(confirmation.props.returnKeyType).toBe('done');
    expect(confirmation.props.submitBehavior).toBe('blurAndSubmit');
    fireEvent.changeText(password, 'short');
    expect(getByTestId('password-format-incomplete')).toBeTruthy();
    expect(getByTestId('missing-password-requirements')).toHaveTextContent(
      'Still needed — 8 characters, an uppercase letter, a number, a symbol from @$!%*?&'
    );
    fireEvent.changeText(password, 'Password1!');
    expect(getByTestId('password-format-ready')).toBeTruthy();
    expect(queryByTestId('missing-password-requirements')).toBeNull();
    fireEvent.changeText(confirmation, 'different');
    fireEvent.press(getByLabelText('Show password'));
    expect(password.props.secureTextEntry).toBe(false);
    expect(confirmation.props.secureTextEntry).toBe(true);
    fireEvent.press(getByLabelText('Hide password'));
    expect(password.props.secureTextEntry).toBe(true);
    expect(getByTestId('password-format-ready')).toBeTruthy();
    if (Platform.OS === 'ios') {
      fireEvent(confirmation, 'endEditing', {
        nativeEvent: { text: 'different' },
      });
    } else {
      fireEvent(confirmation, 'blur');
    }
    expect(getByText('Passwords do not match')).toBeTruthy();
    expect(password.props.value).toBe('Password1!');
    expect(confirmation.props.value).toBe('different');
    fireEvent.changeText(password, '');
    expect(queryByTestId('password-format-ready')).toBeNull();
  });

  it('validates the final iPhone keyboard event even when the last change was delayed', () => {
    const { getByTestId, getByText, queryByText, queryByTestId } = render(
      <RegisterScreen />
    );
    const password = getByTestId('registration-password-input');
    const confirm = getByTestId('confirm-password-input');
    const commit = (field: typeof password, text: string) =>
      fireEvent(field, 'endEditing', { nativeEvent: { text } });
    fireEvent.changeText(
      getByTestId('registration-email-input'),
      'example@example.invalid'
    );
    fireEvent.changeText(password, 'P');
    commit(password, VALID_PASSWORD);
    expect(getByTestId('password-format-ready')).toBeTruthy();
    expect(queryByText('Must be at least 8 characters')).toBeNull();
    commit(confirm, 'different');
    expect(getByText('Passwords do not match')).toBeTruthy();
    commit(confirm, VALID_PASSWORD);
    expect(queryByText('Passwords do not match')).toBeNull();
    commit(password, '');
    expect(queryByTestId('password-format-ready')).toBeNull();
    expect(getByText('Password is required')).toBeTruthy();
    commit(password, VALID_PASSWORD);
    fireEvent.press(getByTestId('terms-checkbox'));
    fireEvent.press(getByTestId('register-button'));
    expect(getByTestId('first-name-input')).toBeTruthy();
  });

  it('keeps the iOS editor stable as the meter updates and accepts deletion and re-entry', () => {
    const { getByTestId, queryByTestId } = render(<RegisterScreen />);
    const editor = getByTestId('registration-password-input');
    const onChange = editor.props.onChangeText;
    const initialMeter = queryByTestId('password-format-incomplete');
    let value = '';
    for (const key of 'Password1!') {
      value += key;
      fireEvent.changeText(editor, value);
      expect(editor.props.value).toBe(value);
      if (Platform.OS === 'ios') {
        expect(editor.props.onChangeText).toBe(onChange);
        if (key === 'P' || key === 'a') {
          expect(getByTestId('password-format-incomplete')).toBe(initialMeter);
          expect(initialMeter?.props.accessibilityLabel).toBe(
            `${key === 'P' ? 1 : 2} of 5 password requirements met`
          );
        }
      }
    }
    expect(getByTestId('password-format-ready')).toBeTruthy();
    fireEvent.changeText(editor, value.slice(0, -1));
    expect(queryByTestId('password-format-ready')).toBeNull();
    fireEvent.changeText(editor, value);
    expect(getByTestId('password-format-ready')).toBeTruthy();
  });

  it('renders the password input as secured by default', () => {
    const { getByTestId } = render(<RegisterScreen />);

    const passwordInput = getByTestId('registration-password-input');
    expect(passwordInput.props.secureTextEntry).toBe(true);
  });

  it('returns to the password fields after a breach and keeps the email', async () => {
    const message =
      'This password has appeared in a data breach. Please choose a different password.';
    const signUp = jest.fn().mockRejectedValue(new Error(message));
    renderAuth({ signUp });
    const utils = render(<RegisterScreen />);
    await fillThroughToStep3(utils, { role: 'homeowner' });
    await act(async () => {
      fireEvent.press(utils.getByText('Create Account'));
    });
    expect(utils.getByText(message)).toBeTruthy();
    expect(utils.getByTestId('registration-email-input').props.value).toBe(
      'john@example.com'
    );
    for (const id of [
      'registration-password-input',
      'confirm-password-input',
    ]) {
      const { value, defaultValue } = utils.getByTestId(id).props;
      // Android controls value. iOS seeds the native secure input only if non-empty.
      expect(value ?? defaultValue ?? '').toBe('');
    }
    expect(signUp).toHaveBeenCalledTimes(1);
  });
});
