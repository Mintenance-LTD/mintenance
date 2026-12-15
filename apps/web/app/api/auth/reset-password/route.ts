import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasRecentRecovery } from '@/lib/recovery-session';
import { createAnonClient, serverSupabase } from '@/lib/api/supabaseServer';
import { checkPasswordResetRateLimit } from '@/lib/rate-limiter';
import { logger } from '@mintenance/shared';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  BadRequestError,
  RateLimitError,
  InternalServerError,
} from '@/lib/errors/api-error';
import { preparePasswordWrite } from '@/lib/checked-password';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { getClientIp } from '@/lib/request-ip';

// 2026-05-01 audit follow-up (check-api-contracts): Zod-validated body
// replaces the manual `typeof accessToken === 'string'` + JWT-pattern
// regex + dual `password` / `newPassword` accepted-key compatibility.
//
// Both web and mobile submit the complete recovery session.
const resetPasswordSchema = z
  .object({
    accessToken: z
      .string()
      .min(50, 'Invalid reset link. Please request a new password reset.')
      .max(4096)
      .regex(
        /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,
        'Invalid reset link. Please request a new password reset.'
      ),
    refreshToken: z.string().min(1).max(4096),
    password: z
      .string()
      .min(1, 'Password is required')
      .max(128, 'Password too long'),
  })
  .strict();

/**
 * POST /api/auth/reset-password
 * Reset user password using access token from email link.
 * Creates its own Supabase client for token-based session.
 */
export const POST = withApiHandler(
  { auth: false, rateLimit: false },
  async (request) => {
    // Check Supabase configuration early
    if (!isSupabaseConfigured) {
      logger.error('Missing Supabase configuration', undefined, {
        service: 'auth',
      });
      throw new InternalServerError(
        'Service configuration error. Please contact support.'
      );
    }

    // Custom rate limiting to prevent abuse
    const rateLimitResult = await checkPasswordResetRateLimit(request);

    if (!rateLimitResult.allowed) {
      logger.warn('Password reset rate limit exceeded', {
        service: 'auth',
        ip: getClientIp(request),
      });
      throw new RateLimitError();
    }

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      throw new BadRequestError('Invalid JSON body');
    }
    const parsed = resetPasswordSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      logger.warn('Password reset failed input validation', {
        service: 'auth',
        ip: getClientIp(request),
        field: first?.path.join('.') ?? 'unknown',
      });
      throw new BadRequestError(first?.message ?? 'Invalid request');
    }
    const { accessToken, refreshToken, password: newPassword } = parsed.data;

    // Initialize anon-key Supabase client for token-based session
    // NOTE: Uses anon client (not serverSupabase) because we need auth.setSession()
    const supabase = createAnonClient();

    // Supabase requires both tokens from the recovery link to restore a session.
    const { data: recovery, error: sessionError } =
      await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

    if (
      sessionError ||
      !recovery?.user?.id ||
      recovery.session?.access_token !== accessToken ||
      !hasRecentRecovery(recovery.session, recovery.user)
    ) {
      logger.warn('Invalid or expired password reset token', {
        service: 'auth',
        error: sessionError?.message,
      });
      throw new BadRequestError(
        'Invalid or expired reset link. Please request a new one.'
      );
    }

    // Update the password
    const { data: userData, error: updateError } =
      await supabase.auth.updateUser({
        password: await preparePasswordWrite(newPassword, {
          userId: recovery.user.id,
        }),
      });

    if (updateError || userData?.user?.id !== recovery.user.id) {
      logger.error('Password update could not be confirmed', undefined, {
        service: 'auth',
      });
      throw new BadRequestError(
        'Failed to reset password. Please request a new reset link.'
      );
    }

    // Sign out the user
    await supabase.auth.signOut();

    // The provider only allows the exact recovery URL. Resolve the next
    // screen after recovery, without trusting client role or redirect hints.
    // A profile outage must not report a completed password change as failed.
    let loginPath = '/login';
    try {
      const { data, error } = await serverSupabase
        .from('profiles')
        .select('role')
        .eq('id', recovery.user.id)
        .single();
      if (!error && data?.role === 'admin') loginPath = '/admin/login';
    } catch {
      logger.warn('Sign-in destination unavailable after recovery', {
        service: 'auth',
      });
    }

    logger.info('Password reset successful', {
      service: 'auth',
      userId: userData?.user?.id,
    });

    return NextResponse.json(
      {
        success: true,
        loginPath,
        message:
          'Password reset successful. Please log in with your new password.',
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
);
