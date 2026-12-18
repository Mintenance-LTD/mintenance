import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { preparePasswordWrite } from '@/lib/checked-password';
import { checkPasswordBreach } from '@mintenance/auth';
import {
  BadRequestError,
  ServiceUnavailableError,
} from '@/lib/errors/api-error';

// 2026-05-01 audit follow-up (check-api-contracts): Zod-validated body
// replaces the manual `typeof password === 'string'` + length pair.
const checkPasswordBreachSchema = z
  .object({
    password: z.string().min(1).max(128),
    signupEmail: z.string().trim().email().max(320).optional(),
  })
  .strict();

/**
 * POST /api/auth/check-password-breach
 *
 * Mobile sign-up receives a one-use value bound to the requested email.
 * Older versions may still probe breach status, but cannot authorise a write.
 *
 * The endpoint receives the raw password over HTTPS, identical privacy posture
 * to the existing register endpoint. The password is never persisted; only the
 * SHA-1 prefix leaves the server (k-anonymity, see packages/auth/src/password-security.ts).
 *
 * Auth: false — needed before account exists.
 * Rate limit: tighter than register so it can't be used as a credential-stuffing
 * oracle (low cost = high enumeration risk if unbounded).
 */
export const POST = withApiHandler(
  {
    auth: false,
    csrf: false,
    rateLimit: { maxRequests: 5, windowMs: 60_000, criticality: 'auth' },
  },
  async (request) => {
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      throw new BadRequestError('Invalid JSON body');
    }
    const parsed = checkPasswordBreachSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestError(
        parsed.error.issues[0]?.message ?? 'Password is required'
      );
    }
    const { password, signupEmail } = parsed.data;
    const headers = { 'Cache-Control': 'private, no-store' };
    if (signupEmail) {
      const authUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
      if (!authUrl) throw new ServiceUnavailableError('Password protection');
      const ticket = await preparePasswordWrite(password, {
        email: signupEmail,
      });
      return NextResponse.json(
        { checked: true, isBreached: false, authUrl, ticket },
        { headers }
      );
    }

    const result = await checkPasswordBreach(password);
    if (result.checked !== true) {
      throw new ServiceUnavailableError('Password security check');
    }

    return NextResponse.json(
      {
        checked: true,
        isBreached: result.isBreached,
        occurrences: result.occurrences ?? null,
      },
      { headers }
    );
  }
);
