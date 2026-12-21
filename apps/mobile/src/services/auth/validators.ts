/**
 * Auth-side validators extracted from `services/AuthService.ts` on
 * 2026-05-09.
 *
 * Mirrors the rules in `@mintenance/auth` but without the bcryptjs
 * dependency (RN doesn't have Node's crypto module). When auth rules
 * change, update both surfaces or factor into a platform-agnostic
 * package.
 *
 * AUDIT_PUNCH_LIST P1 #15 (B2-P1-1) — three different password
 * validators were drifting (5 rules in this file, 3 in
 * ResetPasswordScreen, 1 in ServiceErrorHandler). The breakdown
 * helper below exposes per-rule state so UIs can render strength
 * indicators without re-implementing the rules; all three callers
 * now share one source of truth.
 */

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmailFormat(email: string): boolean {
  return EMAIL_REGEX.test(email);
}

export interface PasswordStrengthBreakdown {
  hasMinLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
}

export interface PasswordStrengthResult {
  valid: boolean;
  message?: string;
  breakdown: PasswordStrengthBreakdown;
}

/**
 * Per-rule breakdown for strength-indicator UIs. Pure inspection —
 * doesn't decide pass/fail. Use `validatePasswordStrength` to gate
 * submit; use this to render the checklist next to the input.
 */
export function getPasswordStrengthBreakdown(
  password: string
): PasswordStrengthBreakdown {
  return {
    hasMinLength: password.length >= 8,
    hasLowercase: /[a-z]/.test(password),
    hasUppercase: /[A-Z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[@$!%*?&]/.test(password),
  };
}

// Only apply the Auth byte limit when setting a new password. Hermes may
// lack TextEncoder. encodeURIComponent also rejects unpaired surrogates.
export function newPasswordEncodingError(password: string): string | undefined {
  try {
    if (password.includes('\0')) return 'Please remove the invalid character.';
    if (
      password.length > 72 ||
      encodeURIComponent(password).replace(/%[0-9a-f]{2}/gi, '_').length > 72
    ) {
      return 'Choose a shorter password (up to 72 UTF-8 bytes).';
    }
  } catch {
    return 'Please remove the invalid character.';
  }
}

export function validatePasswordStrength(
  password: string
): PasswordStrengthResult {
  const breakdown = getPasswordStrengthBreakdown(password);
  const message = newPasswordEncodingError(password);
  if (message) return { valid: false, message, breakdown };

  if (!breakdown.hasMinLength) {
    return {
      valid: false,
      message: 'Password must be at least 8 characters long',
      breakdown,
    };
  }
  if (!breakdown.hasLowercase) {
    return {
      valid: false,
      message: 'Password must contain at least one lowercase letter',
      breakdown,
    };
  }
  if (!breakdown.hasUppercase) {
    return {
      valid: false,
      message: 'Password must contain at least one uppercase letter',
      breakdown,
    };
  }
  if (!breakdown.hasNumber) {
    return {
      valid: false,
      message: 'Password must contain at least one number',
      breakdown,
    };
  }
  if (!breakdown.hasSpecial) {
    return {
      valid: false,
      message: 'Password must contain at least one special character (@$!%*?&)',
      breakdown,
    };
  }
  return { valid: true, breakdown };
}
