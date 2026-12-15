import { randomBytes } from 'node:crypto';
import { preparePasswordWrite } from '@/lib/checked-password';
import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { AdminActivityLogger } from '@/lib/services/admin/AdminActivityLogger';
import { logger } from '@mintenance/shared';
import { z } from 'zod';
import {
  BadRequestError,
  ConflictError,
  InternalServerError,
} from '@/lib/errors/api-error';
import { validateRequest } from '@/lib/validation/validator';
import { sanitizeText, sanitizeEmail } from '@/lib/sanitizer';

const createAdminSchema = z.object({
  email: z
    .string()
    .email('Invalid email')
    .transform((val) => sanitizeEmail(val)),
  firstName: z
    .string()
    .min(1, 'First name required')
    .max(100)
    .transform((val) => sanitizeText(val, 100)),
  lastName: z
    .string()
    .min(1, 'Last name required')
    .max(100)
    .transform((val) => sanitizeText(val, 100)),
});

/**
 * POST /api/admin/users/create-admin
 * Create a new admin account. Only callable by existing admins.
 * Sends an invite email — the new admin sets their own password via the link.
 */
export const POST = withApiHandler(
  {
    roles: ['admin'],
    rateLimit: { maxRequests: 5, windowMs: 60_000 },
    // Creating an admin is a privilege-escalation primitive: a stolen
    // session alone must not be enough to mint another admin account.
    // Same gate the escrow / refund / TOTP-rotate routes use.
    requireMfaVerifiedWithinMinutes: 15,
  },
  async (request, { user: requestingAdmin }) => {
    const validation = await validateRequest(request, createAdminSchema);
    if (validation instanceof (await import('next/server')).NextResponse)
      return validation;
    const { email, firstName, lastName } = validation.data;

    // Check email domain requirement for admin accounts
    if (!email.endsWith('@mintenance.co.uk')) {
      throw new BadRequestError(
        'Admin accounts must use a @mintenance.co.uk email address'
      );
    }

    // Check if user already exists
    const { data: existing, error: existingLookupError } = await serverSupabase
      .from('profiles')
      .select('id, role')
      .eq('email', email)
      .maybeSingle();

    if (existingLookupError) {
      logger.error('Failed to check for an existing admin account', {
        service: 'admin',
        email,
        error: existingLookupError.message,
      });
      throw new InternalServerError(
        'Could not verify whether the account exists'
      );
    }

    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    // Accepting a native invite can generate an unapproved password inside
    // Auth. Start unconfirmed, discard the random password and send only a
    // normal recovery link after we have verified the authoritative role.
    const appUrl = z.string().url().safeParse(process.env.NEXT_PUBLIC_APP_URL);
    if (!appUrl.success || new URL(appUrl.data).protocol !== 'https:') {
      throw new InternalServerError('Admin setup URL is unavailable');
    }
    const setup = new URL('/reset-password?setup=admin', appUrl.data);
    // Separate random byte pairs to avoid the validator's three-character
    // sequences. 22 random bytes plus separators and prefix fit in 72 bytes.
    const password = await preparePasswordWrite(
      'Az8!' +
        Array.from(randomBytes(22), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('!'),
      { email }
    );
    const { data: authData, error: authError } =
      await serverSupabase.auth.admin.createUser({
        email,
        password,
        email_confirm: false,
        user_metadata: { first_name: firstName, last_name: lastName },
      });

    if (authError || !authData.user) {
      logger.error('Failed to create admin user via Supabase Auth', {
        service: 'admin',
        email,
        code: authError?.code,
      });
      throw new InternalServerError('Failed to create admin account');
    }

    try {
      const { data: profile, error } = await serverSupabase
        .from('profiles')
        .update({
          role: 'admin',
          first_name: firstName,
          last_name: lastName,
          updated_at: new Date().toISOString(),
        })
        .eq('id', authData.user.id)
        .eq('email', email)
        .select('id, role')
        .single();
      if (
        error ||
        profile?.id !== authData.user.id ||
        profile?.role !== 'admin'
      ) {
        throw new Error('Admin role unavailable');
      }
      const sent = await serverSupabase.auth.resetPasswordForEmail(email, {
        redirectTo: setup.toString(),
      });
      if (sent.error) throw new Error('Setup email unavailable');
    } catch {
      logger.error('Admin provisioning failed', {
        service: 'admin',
        userId: authData.user.id,
      });
      try {
        const { error: deleteError } =
          await serverSupabase.auth.admin.deleteUser(authData.user.id);
        if (deleteError) {
          logger.error('Failed to clean up partially provisioned admin user', {
            service: 'admin',
            userId: authData.user.id,
            error: deleteError.message,
          });
        }
      } catch (cleanupError) {
        logger.error('Failed to clean up partially provisioned admin user', {
          service: 'admin',
          userId: authData.user.id,
          error:
            cleanupError instanceof Error
              ? cleanupError.message
              : String(cleanupError),
        });
      }
      throw new InternalServerError('Failed to provision admin account');
    }

    await AdminActivityLogger.logFromRequest(
      request,
      requestingAdmin.id,
      'create_admin',
      'user_management',
      `Admin account created for ${email}`,
      'user',
      authData.user.id,
      { email, firstName, lastName }
    );

    logger.info('Admin account created successfully', {
      service: 'admin',
      newAdminId: authData.user.id,
      email,
      createdBy: requestingAdmin.id,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Password setup requested for ${email}. Use the email link to set a password, then sign in at /admin.`,
        user: {
          id: authData.user.id,
          email,
          firstName,
          lastName,
          role: 'admin',
        },
      },
      { status: 201 }
    );
  }
);
