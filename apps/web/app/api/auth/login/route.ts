import { NextResponse } from 'next/server';
import { authManager } from '@/lib/auth-manager';
import {
  checkLoginRateLimit,
  recordSuccessfulLogin,
  createRateLimitHeaders,
} from '@/lib/rate-limiter';
import { validateRequest } from '@/lib/validation/validator';
import { loginSchema } from '@/lib/validation/schemas';
import { logger } from '@mintenance/shared';
import { MFAService } from '@/lib/mfa/mfa-service';
import { serverSupabase } from '@/lib/api/supabaseServer';
import {
  UnauthorizedError,
  BadRequestError,
  RateLimitError,
  InternalServerError,
} from '@/lib/errors/api-error';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { getClientIp } from '@/lib/request-ip';

// Route segment config to ensure proper error handling
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST /api/auth/login
 * Authenticate user with email/password, handle MFA and trusted devices.
 */
export const POST = withApiHandler(
  { auth: false, rateLimit: false },
  async (request) => {
    // Custom rate limiting (login-specific with fail-closed behavior)
    let rateLimitResult;
    try {
      rateLimitResult = await checkLoginRateLimit(request);
    } catch (rateLimitError) {
      logger.error('Rate limit check failed', rateLimitError, {
        service: 'auth',
        ip: getClientIp(request),
      });
      // Fail closed: deny request when rate limiting is unavailable (security-first)
      throw new InternalServerError(
        'Rate limiting service unavailable. Please try again later.'
      );
    }

    if (!rateLimitResult.allowed) {
      logger.warn('Login rate limit exceeded', {
        service: 'auth',
        ip: getClientIp(request),
      });
      throw new RateLimitError();
    }

    // Validate and sanitize input using Zod schema
    let validation;
    try {
      validation = await validateRequest(request, loginSchema);
    } catch (validationError) {
      logger.error('Request validation error', validationError, {
        service: 'auth',
      });
      throw new BadRequestError('Invalid request format');
    }

    if ('headers' in validation) {
      // Validation failed - return error response
      return validation;
    }

    const { email, password, rememberMe } = validation.data;

    // Delegate authentication and cookie handling to AuthManager
    let result;
    try {
      result = await authManager.login(
        { email, password },
        rememberMe || false
      );
    } catch (authError) {
      logger.error('AuthManager login error', authError, {
        service: 'auth',
        email,
      });
      throw new InternalServerError(
        'Authentication service error. Please try again.'
      );
    }

    if (!result.success || !result.user) {
      logger.warn('Login failed', {
        service: 'auth',
        email,
        reason: result.error,
      });
      throw new UnauthorizedError(result.error || 'Invalid email or password');
    }

    // Check if user has MFA enabled and their role
    const { data: userData, error: profileError } = await serverSupabase
      .from('profiles')
      .select('mfa_enabled, role')
      .eq('id', result.user.id)
      .single();

    if (profileError || !userData || userData.role !== result.user.role) {
      throw new UnauthorizedError('Unable to verify account security settings');
    }
    const mfaEnabled = userData.mfa_enabled === true;
    const isAdmin = userData.role === 'admin';

    // Admin accounts MUST have MFA enabled — block login if not set up
    if (isAdmin && !mfaEnabled) {
      const setupSession = await MFAService.createPreMFASession(
        result.user.id,
        getClientIp(request),
        request.headers.get('user-agent') || undefined
      );
      logger.warn('Admin login blocked: MFA not configured', {
        service: 'auth',
        userId: result.user.id,
        email: result.user.email,
      });
      return NextResponse.json(
        {
          requiresMfaSetup: true,
          message:
            'Admin accounts require MFA. Please set up two-factor authentication.',
          preMfaToken: setupSession.sessionToken,
        },
        { status: 403 }
      );
    }

    // Check for trusted device cookie
    const cookieHeader = request.headers.get('cookie');
    const trustedDeviceMatch = cookieHeader?.match(
      /mintenance-trusted-device=([^;]+)/
    );
    const trustedDeviceToken = trustedDeviceMatch?.[1];

    let isTrustedDevice = false;
    if (trustedDeviceToken && mfaEnabled && !isAdmin) {
      const clientIp = getClientIp(request);
      const requestIp = clientIp === 'unknown' ? undefined : clientIp;
      const requestUa = request.headers.get('user-agent') || undefined;
      const validatedUserId = await MFAService.validateTrustedDevice(
        trustedDeviceToken,
        requestIp,
        requestUa
      );
      isTrustedDevice = validatedUserId === result.user.id;

      if (isTrustedDevice) {
        logger.info('Login from trusted device, skipping MFA', {
          service: 'auth',
          userId: result.user.id,
        });
      }
    }

    // If MFA is enabled and not a trusted device, create pre-MFA session
    if (mfaEnabled && !isTrustedDevice) {
      const clientIp = getClientIp(request);
      const ipAddress = clientIp === 'unknown' ? undefined : clientIp;
      const userAgent = request.headers.get('user-agent') || undefined;

      const preMfaSession = await MFAService.createPreMFASession(
        result.user.id,
        ipAddress,
        userAgent
      );

      logger.info('MFA required for login', {
        service: 'auth',
        userId: result.user.id,
        email: result.user.email,
      });

      return NextResponse.json(
        {
          requiresMfa: true,
          preMfaToken: preMfaSession.sessionToken,
          message: 'MFA verification required',
        },
        { status: 200 }
      );
    }

    // Record successful login (for rate limiting)
    try {
      recordSuccessfulLogin(request);
    } catch (recordError) {
      // Log but don't fail the login if rate limit recording fails
      logger.warn('Failed to record successful login', {
        error: recordError,
        service: 'auth',
      });
    }

    logger.info('User logged in successfully', {
      service: 'auth',
      userId: result.user.id,
      email: result.user.email,
    });

    // Create response
    const response = NextResponse.json(
      {
        message: 'Login successful',
        user: {
          id: result.user.id,
          email: result.user.email,
          role: result.user.role,
          firstName: result.user.first_name,
          lastName: result.user.last_name,
          emailVerified: result.user.verified,
          ...(result.agencySetup && { agencySetup: true }),
        },
      },
      { status: 200 }
    );

    // Add cookie headers from auth result
    if (result.cookieHeaders) {
      result.cookieHeaders.forEach((value: string, key: string) => {
        response.headers.append(key, value);
      });
    }

    // Add rate limit headers to successful response
    const headers = createRateLimitHeaders(rateLimitResult);
    Object.entries(headers).forEach(([key, value]) => {
      response.headers.set(key, String(value));
    });

    return response;
  }
);
