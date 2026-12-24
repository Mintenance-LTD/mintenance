import { savedCardsResponse } from '@mintenance/api-contracts';
import { readAccountDeletionOutcome } from '@/lib/account-deletion-outcome';
import { logger } from '@mintenance/shared';
import toast from 'react-hot-toast';
import type { ProfileData, PasswordData } from './types';

/**
 * Save profile data to the server.
 *
 * Audit step 7 (2026-04-29): migrated from `POST /api/user/update-profile`
 * (legacy, camelCase body, mixed image+text update) to
 * `PUT /api/users/profile` (canonical, snake_case body, text-only).
 * Avatar uploads go through the dedicated `uploadAvatar` helper
 * below (now `POST /api/users/avatar`).
 */
export async function saveProfile(
  profileData: ProfileData,
  csrfToken: string | null,
  refresh: () => void,
  original: ProfileData
): Promise<boolean> {
  try {
    const body: Record<string, string | null> = {};
    for (const key of [
      'first_name',
      'last_name',
      'phone',
      'bio',
      'address',
      'city',
      'postcode',
    ] as const) {
      const next = profileData[key].trim();
      if (next === original[key].trim()) continue;
      if ((key === 'first_name' || key === 'last_name') && !next) {
        toast.error('First and last names are required');
        return false;
      }
      body[key] = next || (key === 'bio' || key === 'city' ? '' : null);
    }
    if (Object.keys(body).length === 0) return true;
    const response = await fetch('/api/users/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      },
      body: JSON.stringify(body),
    });

    if (response.ok) {
      const saved = await response.json();
      await refresh();
      if (
        saved?.success !== true ||
        !saved.profile ||
        Object.entries(body).some(([key, value]) => {
          if (!Object.prototype.hasOwnProperty.call(saved.profile, key)) return true;
          const canonical = (text: unknown) => {
            const normalized = String(text ?? '')
              .normalize('NFC')
              .trim()
              .replace(/\s+/g, ' ');
            return key === 'postcode' ? normalized.toUpperCase() : normalized;
          };
          return canonical(saved.profile[key]) !== canonical(value);
        })
      ) {
        toast.error(
          'We could not confirm all changes. Check your profile before trying again.'
        );
        return false;
      }
      toast.success('Profile updated successfully');
      return true;
    } else {
      toast.error('Failed to update profile');
      return false;
    }
  } catch {
    toast.error('Error updating profile');
    return false;
  }
}

/**
 * Upload avatar image.
 *
 * Audit step 7 (2026-04-29): migrated from
 * `POST /api/user/update-profile` (legacy multipart bundling
 * `profileImage` with non-image fields) to
 * `POST /api/users/avatar` — the dedicated avatar surface that
 * writes to the `avatars` bucket and properly cleans up the
 * previous blob (commit `1a78fc63`).
 */
export async function uploadAvatar(
  file: File,
  csrfToken: string | null,
  refresh: () => void
): Promise<string | null> {
  const formData = new FormData();
  // The canonical route reads the field name `avatar` (the legacy
  // multipart route read `profileImage`).
  formData.append('avatar', file);

  try {
    const response = await fetch('/api/users/avatar', {
      method: 'POST',
      headers: csrfToken ? { 'x-csrf-token': csrfToken } : {},
      body: formData,
    });

    if (response.ok) {
      const data = await response.json();
      if (data.profile_image_url) {
        toast.success('Profile picture updated');
        refresh();
        return data.profile_image_url as string;
      }
    } else {
      toast.error('Failed to upload image');
    }
  } catch {
    toast.error('Error uploading image');
  }
  return null;
}

/** Change password through the actor-bound server operation. */
export async function changePassword(
  passwordData: PasswordData,
  _userEmail: string
): Promise<boolean> {
  const { changeAccountPassword } =
    await import('@/lib/change-account-password');
  return changeAccountPassword(passwordData);
}

/** Export user data as downloadable JSON */
export async function exportUserData(
  csrfToken: string | null
): Promise<boolean> {
  try {
    const response = await fetch('/api/user/export-data', {
      method: 'POST',
      headers: csrfToken ? { 'x-csrf-token': csrfToken } : {},
    });
    if (response.ok) {
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-data.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success('Data exported successfully!');
      return true;
    } else {
      toast.error('Failed to export data');
      return false;
    }
  } catch {
    toast.error('Error exporting data');
    return false;
  }
}

/** Delete user account */
export async function deleteAccount(
  csrfToken: string | null
): Promise<boolean> {
  try {
    const response = await fetch('/api/user/delete-account', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      },
      body: JSON.stringify({ confirmation: 'DELETE' }),
    });
    if (response.ok) {
      const outcome = readAccountDeletionOutcome(
        await response.json(),
        response.status
      );
      if (outcome.completed) toast.success('Account deleted successfully');
      else window.alert(outcome.notice);
      window.location.href = outcome.completed
        ? '/login?deleted=true'
        : '/login';
      return true;
    }
    // 2026-05-27 audit-75 P1: the route returns 409 with
    // `{ error, blockers: [...], help }` when held escrow / active
    // jobs / open disputes / signed-unfunded contracts block the
    // hard-delete. Previously we showed the generic "Failed to
    // delete account" toast and the user had no idea what to fix.
    // Now: parse the body, surface each blocker message as its own
    // toast (each is short + actionable — "X escrow payment(s)
    // still in flight... settle them before deleting") plus the
    // top-level error as a header toast. 422 / 500 paths fall
    // through to the same generic message via the `error` field.
    let parsed: {
      error?: string;
      blockers?: Array<{ code?: string; message?: string }>;
      help?: string;
    } = {};
    try {
      parsed = (await response.json()) as typeof parsed;
    } catch {
      // body wasn't JSON — fall through to generic
    }
    if (Array.isArray(parsed.blockers) && parsed.blockers.length > 0) {
      toast.error(parsed.error || 'Resolve these before deleting your account');
      parsed.blockers.forEach((b) => {
        if (b && typeof b.message === 'string') {
          toast.error(b.message);
        }
      });
    } else {
      toast.error(parsed.error || 'Failed to delete account');
    }
    return false;
  } catch {
    toast.error('Error deleting account');
    return false;
  }
}

/** Send phone verification code */
export async function sendVerificationCode(
  phone: string,
  csrfToken: string | null
): Promise<boolean> {
  if (!csrfToken) {
    toast.error('Security token not available. Please refresh the page.');
    return false;
  }

  try {
    toast.loading('Sending verification code...', { id: 'verify' });

    const sendResponse = await fetch('/api/auth/verify-phone', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      credentials: 'include',
      body: JSON.stringify({
        action: 'send',
        phoneNumber: phone,
      }),
    });

    const sendData = await sendResponse.json();

    if (!sendResponse.ok) {
      toast.error(sendData.error || 'Failed to send verification code', {
        id: 'verify',
      });
      return false;
    }

    toast.success('Verification code sent to your phone!', { id: 'verify' });
    return true;
  } catch (error) {
    logger.error('Verification error:', error);
    toast.error('Failed to send verification code. Please try again.', {
      id: 'verify',
    });
    return false;
  }
}

/** Verify phone with code */
export async function verifyPhoneCode(
  code: string,
  csrfToken: string | null
): Promise<boolean> {
  if (code.length !== 6) {
    toast.error('Please enter a 6-digit code');
    return false;
  }

  try {
    toast.loading('Verifying code...', { id: 'verify-code' });

    const verifyResponse = await fetch('/api/auth/verify-phone', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-csrf-token': csrfToken || '',
      },
      credentials: 'include',
      body: JSON.stringify({
        action: 'verify',
        code,
      }),
    });

    const verifyData = await verifyResponse.json();

    if (!verifyResponse.ok) {
      toast.error(verifyData.error || 'Invalid verification code', {
        id: 'verify-code',
      });
      return false;
    }

    toast.success('Phone number verified successfully!', { id: 'verify-code' });
    return true;
  } catch (error) {
    logger.error('Verification error:', error);
    toast.error('Verification failed. Please try again.', {
      id: 'verify-code',
    });
    return false;
  }
}

/** Resend verification code */
export async function resendVerificationCode(
  phoneNumber: string,
  csrfToken: string | null
): Promise<boolean> {
  try {
    toast.loading('Resending code...', { id: 'resend' });

    const resendResponse = await fetch('/api/auth/verify-phone', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-csrf-token': csrfToken || '',
      },
      credentials: 'include',
      body: JSON.stringify({
        action: 'send',
        phoneNumber,
      }),
    });

    if (resendResponse.ok) {
      toast.success('New verification code sent!', { id: 'resend' });
      return true;
    } else {
      toast.error('Failed to resend code. Please try again.', { id: 'resend' });
      return false;
    }
  } catch {
    toast.error('Failed to resend code', { id: 'resend' });
    return false;
  }
}

/** Toggle privacy setting */
export async function togglePrivacySetting(
  key: 'profileVisible' | 'shareActivityData',
  currentSettings: { profileVisible: boolean; shareActivityData: boolean },
  csrfToken: string | null
): Promise<{ profileVisible: boolean; shareActivityData: boolean } | null> {
  const updated = { ...currentSettings, [key]: !currentSettings[key] };
  try {
    const res = await fetch('/api/users/settings', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      },
      body: JSON.stringify({ privacy: updated }),
    });
    if (!res.ok) {
      toast.error('Failed to save privacy setting');
      return null;
    }
    return updated;
  } catch {
    toast.error('Failed to save privacy setting');
    return null;
  }
}

/** Fetch payment methods */
export interface PaymentMethod {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  isDefault: boolean;
}

export async function fetchPaymentMethods(): Promise<PaymentMethod[]> {
  const res = await fetch('/api/payments/methods', { cache: 'no-store' });
  if (!res.ok) throw new Error('Unable to load saved cards');
  const { paymentMethods } = savedCardsResponse.parse(await res.json());
  return paymentMethods.map(({ id, card, isDefault }) => ({
    id,
    ...card,
    isDefault,
  }));
}

/** Fetch privacy settings */
export async function fetchPrivacySettings(): Promise<{
  profileVisible: boolean;
  shareActivityData: boolean;
} | null> {
  try {
    const res = await fetch('/api/users/settings');
    if (res.ok) {
      const json = await res.json();
      const privacy = json.privacy ?? json.data?.privacy;
      if (privacy && typeof privacy === 'object')
        return {
          profileVisible:
            (privacy.profileVisible ?? privacy.profile_visible ?? true) ===
            true,
          shareActivityData: privacy.shareActivityData === true,
        };
    }
  } catch {
    // defaults are fine
  }
  return null;
}
