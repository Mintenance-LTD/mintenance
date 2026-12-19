import { supabaseUrl } from '../../config/supabase';
import { mobileApiClient } from '../../utils/mobileApiClient';

function passwordError(error: unknown) {
  const message =
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
      ? error.message
      : '';
  if (/breach/i.test(message))
    return new Error(
      'This password has appeared in a data breach. Please choose a different password.'
    );
  if (/sequential characters/i.test(message))
    return new Error(
      'Please avoid sequences such as 123 or abc in your password.'
    );
  if (/too common/i.test(message))
    return new Error('Please choose a less common password.');
  if (/72 UTF-8/.test(message))
    return new Error(
      'Please choose a shorter password (up to 72 UTF-8 bytes).'
    );
  if (/expired|invalid reset/i.test(message))
    return new Error('This reset link has expired. Please request a new one.');
  return new Error(
    'Password security check is unavailable. Please try again shortly.'
  );
}

export async function prepareSignupPassword(
  password: string,
  email: string
): Promise<string> {
  try {
    const result = await mobileApiClient.post<{
      checked: boolean;
      isBreached: boolean;
      authUrl?: string;
      ticket?: string;
      mode?: 'compatibility';
    }>('/api/auth/check-password-breach', { password, signupEmail: email });
    if (result?.isBreached === true) throw new Error('breach');
    if (
      result?.checked !== true ||
      result.isBreached !== false ||
      !supabaseUrl ||
      result.authUrl !== supabaseUrl.replace(/\/$/, '')
    )
      throw new Error('Unverified password check');
    if (result.mode === 'compatibility' && result.ticket === undefined)
      return password;
    if (
      result.mode !== undefined ||
      typeof result.ticket !== 'string' ||
      !/^Mw1![a-f0-9]{64}$/.test(result.ticket)
    ) {
      throw new Error('Missing approval');
    }
    return result.ticket;
  } catch (error) {
    throw passwordError(error);
  }
}

export async function resetRecoveredPassword(
  password: string,
  accessToken: string,
  refreshToken: string
) {
  try {
    const result = await mobileApiClient.post<{ success: boolean }>(
      '/api/auth/reset-password',
      { password, accessToken, refreshToken }
    );
    if (result?.success !== true) throw new Error('Unconfirmed reset');
  } catch (error) {
    throw passwordError(error);
  }
}
