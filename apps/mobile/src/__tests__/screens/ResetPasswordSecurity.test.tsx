import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import ResetPasswordScreen from '../../screens/auth/ResetPasswordScreen';
import { supabase } from '../../config/supabase';
import { mobileApiClient } from '../../utils/mobileApiClient';

jest.mock('../../utils/mobileApiClient');
jest.mock('../../config/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn(), signOut: jest.fn(), updateUser: jest.fn() },
  },
}));
jest.mock('../../hooks/useScreenCaptureGuard', () => ({
  useScreenCaptureGuard: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../components/ui/Input', () => ({
  Input: (props: object) =>
    require('react').createElement(require('react-native').TextInput, props),
}));
jest.mock('../../components/ui/Button', () => ({
  Button: ({
    title,
    onPress,
    disabled,
  }: {
    title: string;
    onPress: () => void;
    disabled: boolean;
  }) =>
    require('react').createElement(
      require('react-native').TouchableOpacity,
      { onPress, disabled },
      require('react').createElement(require('react-native').Text, null, title)
    ),
}));
jest.mock('../../components/ui/Banner', () => ({
  Banner: ({ message }: { message: string }) =>
    require('react').createElement(require('react-native').Text, null, message),
}));

const post = mobileApiClient.post as jest.Mock;
const update = supabase.auth.updateUser as jest.Mock;
beforeEach(() => {
  jest.clearAllMocks();
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({
    data: { session: { access_token: 'access', refresh_token: 'refresh' } },
  });
});
function submit() {
  const screen = render(
    <ResetPasswordScreen
      navigation={{ navigate: jest.fn(), goBack: jest.fn() } as never}
      route={{ params: {} } as never}
    />
  );
  fireEvent.changeText(
    screen.getByPlaceholderText('New Password'),
    'SyntheticFresh9!'
  );
  fireEvent.changeText(
    screen.getByPlaceholderText('Confirm Password'),
    'SyntheticFresh9!'
  );
  fireEvent.press(screen.getByText('Reset Password'));
  return screen;
}
it('leaves a different session alone if the account changed during reset', async () => {
  post.mockImplementationOnce(async () => {
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({
      data: { session: { access_token: 'different', refresh_token: 'other' } },
    });
    return { success: true };
  });
  const screen = submit();
  await waitFor(() =>
    expect(screen.getByText('Password Updated!')).toBeTruthy()
  );
  expect(supabase.auth.signOut).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it('updates the password only after a completed clean lookup', async () => {
  post.mockResolvedValue({ success: true });
  const screen = submit();
  await waitFor(() =>
    expect(screen.getByText('Password Updated!')).toBeTruthy()
  );
  expect(post).toHaveBeenCalledWith('/api/auth/reset-password', {
    accessToken: 'access',
    refreshToken: 'refresh',
    password: 'SyntheticFresh9!',
  });
  expect(update).not.toHaveBeenCalled();
  expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
});
it.each([
  { checked: true, isBreached: true },
  { checked: false, isBreached: false },
  { isBreached: false },
])('blocks reset for a breached or unchecked password: %j', async (result) => {
  post.mockResolvedValue(result);
  const screen = submit();
  await waitFor(() =>
    expect(screen.getByText(/Please (choose|try)/)).toBeTruthy()
  );
  expect(update).not.toHaveBeenCalled();
});
it('keeps the existing password when the lookup fails', async () => {
  post.mockRejectedValue(new Error('offline'));
  const screen = submit();
  await waitFor(() =>
    expect(screen.getByText(/Please try again shortly/)).toBeTruthy()
  );
  expect(update).not.toHaveBeenCalled();
});

it('requires a full session and never falls back to a direct update', async () => {
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({
    data: { session: null },
  });
  const screen = submit();
  await waitFor(() =>
    expect(screen.getByText(/link has expired/)).toBeTruthy()
  );
  expect(post).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});
it('shows a breach rejection without signing out or writing the password', async () => {
  post.mockRejectedValue(new Error('Password has appeared in a data breach'));
  const screen = submit();
  await waitFor(() => expect(screen.getByText(/breach/)).toBeTruthy());
  expect(supabase.auth.signOut).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});
