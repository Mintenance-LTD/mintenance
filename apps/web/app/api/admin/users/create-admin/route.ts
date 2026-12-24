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
import { personName } from '@mintenance/api-contracts';

const createAdminSchema = z
  .object({
    email: z.string().trim().max(320).email('Invalid email').toLowerCase(),
    firstName: personName('First'),
    lastName: personName('Last'),
  })
  .strict();

/**
 * POST /api/admin/users/create-admin
 * Create a new admin account. Only callable by existing admins.
 * Sends an invite email — the new admin sets their own password via the link.
 */
export const POST = withApiHandler(
  {
    roles: ['admin'],
    requireDbAdmin: true,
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
        code: existingLookupError.code,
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
    const setup = new URL('/reset-password', appUrl.data);
    // Separate random byte pairs to avoid the validator's three-character
    // sequences. 22 random bytes plus separators and prefix fit in 72 bytes.
    const password = await preparePasswordWrite(
      'Az8!' +
        Array.from(randomBytes(22), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('!'),
      { email }
    );
    // Reserve this one GoTrue ID. An ordinary signup for the same email
    // must never consume the staff approval or acquire an admin role.
    const approval = await serverSupabase.rpc('issue_registration_admission', {
      p_email: email,
      p_purpose: 'staff',
      p_admin: requestingAdmin.id,
    });
    const admission = z.string().uuid().safeParse(approval.data);
    if (approval.error || !admission.success) {
      throw new InternalServerError('Could not approve admin setup');
    }
    const { data: authData, error: authError } =
      await serverSupabase.auth.admin.createUser({
        id: admission.data,
        email,
        password,
        email_confirm: false,
        user_metadata: { first_name: firstName, last_name: lastName },
      });

    if (
      authError ||
      authData.user?.id !== admission.data ||
      authData.user.email?.toLowerCase() !== email
    ) {
      logger.error('Failed to create admin user via Supabase Auth', {
        service: 'admin',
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
            code: deleteError.code,
          });
        }
      } catch {
        logger.error('Failed to clean up partially provisioned admin user', {
          service: 'admin',
          userId: authData.user.id,
        });
      }
      throw new InternalServerError('Failed to provision admin account');
    }

    await AdminActivityLogger.logFromRequest(
      request,
      requestingAdmin.id,
      'create_admin',
      'user_management',
      'Admin account created',
      'user',
      authData.user.id
    );

    logger.info('Admin account created successfully', {
      service: 'admin',
      newAdminId: authData.user.id,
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
