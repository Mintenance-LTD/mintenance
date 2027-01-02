'use client';
import { personName } from '@mintenance/api-contracts';

import React from 'react';
import { z } from 'zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCSRF } from '@/lib/hooks/useCSRF';
import { rememberAgencyReturn } from '@/lib/auth/agency-return';
import { agencyIntent } from '@/lib/validation/agency-intent';
import { CUSTOMER_TERMS_VERSION } from '@mintenance/shared';

/**
 * Register form schema + submit logic, extracted from RegisterForm so
 * the presentational component stays under the 500-line per-file cap.
 */

export type Role = 'homeowner' | 'contractor';
// An agency manages properties with the existing homeowner permissions.
// Choosing this route never grants a plan, team membership or beta access.
export type RegistrationChoice = Role | 'agency';
export function accountRole(choice: RegistrationChoice): Role {
  return choice === 'contractor' ? 'contractor' : 'homeowner';
}

export const registerFormSchema = z
  .object({
    email: z.string().email('Invalid email address'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
      .regex(/\d/, 'Password must contain at least one number')
      .regex(
        /[^A-Za-z0-9]/,
        'Password must contain at least one special character'
      ),
    confirmPassword: z.string(),
    firstName: personName('First'),
    lastName: personName('Last'),
    phone: z
      .string()
      .trim()
      .refine((value) => {
        const number = value.replace(/[\s\-()]/g, '');
        return !value || /^(?:0\d{9,10}|\+?[1-9]\d{9,14})$/.test(number);
      }, 'Enter a valid phone number, for example 07700 900000')
      .optional()
      .or(z.literal('')),
    role: z.enum(['homeowner', 'contractor']),
    agency: agencyIntent.optional(),
    acceptTerms: z
      .boolean()
      .refine(
        (val) => val === true,
        'You must accept the terms and conditions'
      ),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ['confirmPassword'],
  })
  // Mirrors the same rule on the server's registerSchema
  // (lib/validation/schemas-auth.ts). Without it the form happily submitted a
  // homeowner with no phone — which the field label still called optional —
  // and the API rejected it with a bare "Validation failed" that named no
  // field, so homeowner signup dead-ended with nothing to correct.
  .refine((data) => !(data.role === 'homeowner' && !data.phone), {
    message: 'Enter a phone number to continue',
    path: ['phone'],
  });

export type RegisterFormData = z.infer<typeof registerFormSchema>;

export type SubmitStatus = 'idle' | 'success' | 'error';

export function useRegisterSubmit() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { csrfToken, loading: csrfLoading } = useCSRF();
  const [submitStatus, setSubmitStatus] = React.useState<SubmitStatus>('idle');
  const [errorMessage, setErrorMessage] = React.useState('');
  const [verificationRequired, setVerificationRequired] = React.useState(false);
  const [verificationEmail, setVerificationEmail] = React.useState('');
  const [resending, setResending] = React.useState(false);
  const [resendMessage, setResendMessage] = React.useState('');
  const [verificationLoginPath, setVerificationLoginPath] =
    React.useState('/login');

  const roleParam = searchParams?.get('role') ?? null;
  const inviteToken = searchParams?.get('invite') ?? null;
  const teamToken = z
    .string()
    .uuid()
    .safeParse(searchParams?.get('teamInvite'));
  const [staff, setStaff] = React.useState(!inviteToken && teamToken.success);
  const [choice, setChoice] = React.useState<RegistrationChoice>(
    !inviteToken && (roleParam === 'contractor' || roleParam === 'agency')
      ? roleParam
      : 'homeowner'
  );

  const onSubmit = async (data: RegisterFormData) => {
    if (!csrfToken) {
      setErrorMessage('Security token not available. Please refresh the page.');
      setSubmitStatus('error');
      return;
    }

    setSubmitStatus('idle');
    setErrorMessage('');

    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify({
          email: data.email,
          password: data.password,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone,
          role: data.role,
          ...(choice === 'agency' &&
            !staff &&
            !inviteToken && { agency: agencyIntent.parse(data.agency) }),
          termsVersion: CUSTOMER_TERMS_VERSION,
          termsAccepted: data.acceptTerms,
        }),
      });

      const responseData = await response.json();

      if (!response.ok) {
        if (response.status === 429) {
          throw new Error(
            'Too many registration attempts. Please try again later.'
          );
        } else if (response.status === 400) {
          const errorMsg =
            responseData.error?.message ||
            responseData.error ||
            responseData.message ||
            'Invalid registration data. Please check your information.';
          if (
            typeof errorMsg !== 'string' ||
            /database error saving new user|invitation required/i.test(errorMsg)
          ) {
            throw new Error(
              'We couldn’t create your account. Check that you used the email on your current beta invitation. If the problem continues, contact support.'
            );
          }
          throw new Error(errorMsg);
        } else if (response.status === 403) {
          throw new Error(
            responseData.error?.message === 'CSRF validation failed' ||
              responseData.error === 'CSRF validation failed'
              ? 'Security token expired. Please refresh the page and try again.'
              : 'Access denied. Please refresh the page and try again.'
          );
        } else {
          throw new Error('Registration failed. Please try again.');
        }
      }

      setSubmitStatus('success');
      rememberAgencyReturn(
        responseData.requiresEmailVerification === true &&
          !inviteToken &&
          choice === 'agency'
      );
      const returnPath = inviteToken
        ? `/register/invitation?token=${encodeURIComponent(inviteToken)}`
        : teamToken.success && staff && choice === 'agency'
          ? '/accept-invite?token=' + encodeURIComponent(teamToken.data)
          : data.role === 'contractor'
            ? '/contractor/onboarding'
            : choice === 'agency'
              ? '/agency'
              : '/onboarding/homeowner';
      if (responseData.requiresEmailVerification === true) {
        setVerificationEmail(data.email);
        setVerificationRequired(true);
        setVerificationLoginPath(
          `/login?redirect=${encodeURIComponent(returnPath)}`
        );
        return;
      }
      setTimeout(() => {
        router.push(returnPath);
        router.refresh();
      }, 1500);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Registration failed. Please try again.'
      );
      setSubmitStatus('error');
    }
  };

  const resendVerification = async () => {
    if (resending || !csrfToken || !verificationEmail) return;
    setResending(true);
    setResendMessage('');
    try {
      const response = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify({ email: verificationEmail }),
      });
      const result = await response.json();
      if (response.ok && choice === 'agency' && !inviteToken)
        rememberAgencyReturn(true);
      setResendMessage(
        response.ok
          ? result.message
          : 'Unable to resend right now. Please wait a few minutes and try again.'
      );
    } catch {
      setResendMessage('Connection interrupted. Please try again.');
    } finally {
      setResending(false);
    }
  };

  return {
    csrfToken,
    csrfLoading,
    submitStatus,
    errorMessage,
    onSubmit,
    choice,
    setChoice,
    tenantInvite: Boolean(inviteToken),
    staff,
    setStaff,
    verificationRequired,
    verificationLoginPath,
    resendVerification,
    resending,
    resendMessage,
  };
}
