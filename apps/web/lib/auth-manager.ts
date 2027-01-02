import { preparePasswordWrite } from '@/lib/checked-password';
import {
  BadRequestError,
  ServiceUnavailableError,
} from '@/lib/errors/api-error';
import {
  verifyToken,
  clearAuthCookie,
  createTokenPair,
  revokeAllTokens,
  createAuthCookieHeaders,
} from './auth';
import { DatabaseManager, type User } from './database';
import { config } from './config';
import { logger } from '@mintenance/shared';
import { createAnonClient, serverSupabase } from './api/supabaseServer';
import { getAppUrl } from './env';
import { readAgencyIntent } from './validation/agency-intent';
import type {
  AuthResult,
  LoginCredentials,
  RegisterData,
} from './auth-manager/types';
import {
  mapLoginAuthError,
  mapRegisterAuthError,
  mapRegistrationThrownError,
} from './auth-manager/error-mappers';
import {
  buildLoginFallbackUser,
  buildRegisterFallbackUser,
} from './auth-manager/profile-helpers';
import {
  fetchProfileWithRetry,
  ensureProfileExists,
} from './auth-manager/profile-sync';

// Re-export public types to preserve the existing public API.
export type { AuthResult, LoginCredentials, RegisterData };

/**
 * Unified authentication manager for web applications
 * Handles user authentication, registration, and session management
 */
export class AuthManager {
  private static instance: AuthManager;

  private constructor() {}

  public static getInstance(): AuthManager {
    if (!AuthManager.instance) {
      AuthManager.instance = new AuthManager();
    }
    return AuthManager.instance;
  }

  /**
   * Authenticate user with email and password using Supabase Auth
   */
  async login(
    credentials: LoginCredentials,
    rememberMe: boolean = false
  ): Promise<AuthResult> {
    try {
      const { email, password } = credentials;

      // Validate input
      if (!email?.trim() || !password?.trim()) {
        return {
          success: false,
          error: 'Email and password are required',
        };
      }

      // Validate email format
      if (!DatabaseManager.isValidEmail(email)) {
        return {
          success: false,
          error: 'Please provide a valid email address',
        };
      }

      logger.info('Attempting login with Supabase Auth', {
        email,
        service: 'auth',
      });

      // Authenticate with Supabase Auth
      const { data: authData, error: authError } =
        await createAnonClient().auth.signInWithPassword({
          email,
          password,
        });

      if (authError) {
        logger.error('Supabase Auth login failed', authError, {
          email,
          service: 'auth',
        });

        const mapped = mapLoginAuthError(authError);
        return { success: false, error: mapped.error };
      }

      if (!authData.user) {
        logger.error('No user returned from Supabase Auth login', undefined, {
          service: 'auth',
        });
        return {
          success: false,
          error: 'Login failed. Please try again.',
        };
      }

      logger.info('Supabase Auth login successful', {
        userId: authData.user.id,
        service: 'auth',
      });

      // Get user profile from profiles table
      const { data: userProfile, error: profileError } = await serverSupabase
        .from('profiles')
        .select(
          'id, email, first_name, last_name, role, created_at, updated_at, verified, phone, deleted_at'
        )
        .eq('id', authData.user.id)
        .single();

      if (userProfile?.deleted_at) {
        return {
          success: false,
          error:
            'This account is deactivated. See the Privacy Policy for help with your data.',
        };
      }

      if (profileError || !userProfile) {
        logger.warn('User profile not found in profiles table', {
          userId: authData.user.id,
          error: profileError,
          service: 'auth',
        });
        // Return fallback user from auth metadata
      }

      const user = userProfile || buildLoginFallbackUser(authData.user, email);

      if (user.role === 'admin') return { success: true, user };

      // Create and set JWT token pair from Supabase session
      const { accessToken, refreshToken } = await createTokenPair(
        {
          id: user.id,
          email: user.email,
          role: user.role,
        },
        undefined,
        undefined
      );

      const cookieHeaders = createAuthCookieHeaders(
        accessToken,
        rememberMe,
        refreshToken
      );

      return {
        success: true,
        user,
        ...(user.role === 'homeowner' &&
          readAgencyIntent(authData.user.user_metadata) && {
            agencySetup: true,
          }),
        cookieHeaders,
      };
    } catch (error) {
      logger.error('Login error', error, { service: 'auth' });
      return {
        success: false,
        error: 'An unexpected error occurred during login',
      };
    }
  }

  /**
   * Register new user
   */
  async register(userData: RegisterData): Promise<AuthResult> {
    try {
      logger.info('Starting user registration with Supabase Auth', {
        email: userData.email,
        service: 'auth',
      });

      // Validate email format
      if (!DatabaseManager.isValidEmail(userData.email)) {
        logger.warn('Invalid email format provided', {
          email: userData.email,
          service: 'auth',
        });
        return {
          success: false,
          error: 'Please provide a valid email address',
        };
      }

      // Validate password strength
      logger.info('Validating password strength', { service: 'auth' });
      const passwordValidation = DatabaseManager.isValidPassword(
        userData.password
      );
      if (!passwordValidation.valid) {
        logger.warn('Password validation failed', {
          email: userData.email,
          errors: passwordValidation.message,
          service: 'auth',
        });
        return {
          success: false,
          error: passwordValidation.message,
        };
      }
      logger.info('Password validation passed', { service: 'auth' });

      // Check if user already exists in public.users before attempting registration
      logger.info('Checking if user already exists', {
        email: userData.email,
        service: 'auth',
      });
      const { data: existingUser } = await serverSupabase
        .from('profiles')
        .select('id, email, role')
        .eq('email', userData.email)
        .maybeSingle();

      if (existingUser) {
        logger.warn('Registration attempted with existing email', {
          email: userData.email,
          existingRole: existingUser.role,
          requestedRole: userData.role,
          service: 'auth',
        });
        return {
          success: false,
          error:
            'An account with this email already exists. Please sign in instead.',
        };
      }

      // Use Supabase Auth to create user (unified with mobile app)
      logger.info('Creating user with Supabase Auth', {
        email: userData.email,
        service: 'auth',
      });
      const { data: authData, error: initialAuthError } =
        await createAnonClient().auth.signUp({
          email: userData.email,
          password: await preparePasswordWrite(userData.password, {
            email: userData.email,
          }),
          options: {
            data: {
              first_name: userData.first_name,
              last_name: userData.last_name,
              role: userData.role,
              ...(userData.agency &&
                userData.role === 'homeowner' && {
                  agency_name: userData.agency.name,
                  agency_portfolio_size: userData.agency.portfolioSize,
                }),
              phone: userData.phone || null,
              full_name: `${userData.first_name} ${userData.last_name}`,
              ...(userData.termsVersion && userData.termsAccepted === true
                ? { terms_version: userData.termsVersion, terms_accepted: true }
                : {}),
            },
            emailRedirectTo: `${getAppUrl()}/auth/callback`,
          },
        });
      const authError = initialAuthError;

      if (authError) {
        logger.error('Supabase Auth registration failed', authError, {
          email: userData.email,
          service: 'auth',
        });

        if (
          authError.message.includes('already registered') ||
          authError.message.includes('already exists') ||
          authError.message.includes('User already registered') ||
          authError.message.includes('email address is already registered')
        ) {
          logger.warn('Registration attempted with existing email', {
            email: userData.email,
            service: 'auth',
          });
        }

        const mapped = mapRegisterAuthError(authError);
        return { success: false, error: mapped.error };
      }

      if (!authData.user) {
        logger.error('No user returned from Supabase Auth', undefined, {
          service: 'auth',
        });
        return {
          success: false,
          error: 'Registration failed. Please try again.',
        };
      }

      logger.info('User created in Supabase Auth', {
        userId: authData.user.id,
        email: authData.user.email,
        service: 'auth',
      });

      // Wait for the database trigger to create profile in public.users
      const { profile: fetchedProfile, lastError: fetchError } =
        await fetchProfileWithRetry(authData.user.id);
      let publicUserProfile = fetchedProfile;

      if (fetchError || !publicUserProfile) {
        logger.warn('User not found in public.users after trigger retries', {
          userId: authData.user.id,
          error: fetchError,
          service: 'auth',
        });

        // Try to manually create the profile if trigger failed
        publicUserProfile = await ensureProfileExists(authData.user, userData);
      }

      const user =
        publicUserProfile || buildRegisterFallbackUser(authData.user, userData);

      // Auth, not profile metadata, decides whether the address is confirmed.
      // Issuing our own cookies here would bypass Supabase's confirmation gate.
      if (!authData.user.email_confirmed_at) {
        return {
          success: true,
          user: { ...user, verified: false },
          requiresEmailVerification: true,
        };
      }

      // Create and set JWT token pair for immediate login
      logger.info('Creating JWT tokens', { userId: user.id, service: 'auth' });
      const { accessToken, refreshToken } = await createTokenPair(
        {
          id: user.id,
          email: user.email,
          role: user.role,
        },
        undefined,
        undefined
      );
      logger.info('JWT tokens created', { userId: user.id, service: 'auth' });

      logger.info('Creating authentication cookie headers', {
        userId: user.id,
        service: 'auth',
      });
      const cookieHeaders = createAuthCookieHeaders(
        accessToken,
        false,
        refreshToken
      );
      logger.info('Authentication cookie headers created', {
        userId: user.id,
        service: 'auth',
      });

      logger.info('Registration completed successfully', {
        userId: user.id,
        email: user.email,
        service: 'auth',
      });
      return {
        success: true,
        user,
        cookieHeaders,
      };
    } catch (error) {
      if (
        error instanceof BadRequestError ||
        error instanceof ServiceUnavailableError
      )
        throw error;
      logger.error('Registration error', error, {
        service: 'auth',
        email: userData.email,
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error instanceof Error ? error.stack : undefined,
      });

      // Handle specific error types
      if (error instanceof Error) {
        const mapped = mapRegistrationThrownError(error);
        if (mapped) {
          // Log specifically for refresh-token storage failures (recoverable)
          if (error.message.includes('Failed to store refresh token')) {
            logger.error(
              'Refresh token storage failed, but user was created',
              error,
              {
                email: userData.email,
                service: 'auth',
              }
            );
          }
          return { success: false, error: mapped };
        }
      }

      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'An unexpected error occurred during registration',
      };
    }
  }

  /**
   * Logout user by clearing authentication cookies and revoking tokens
   */
  async logout(userId?: string): Promise<void> {
    try {
      // Revoke all refresh tokens for the user
      if (userId) {
        await revokeAllTokens(userId);
      }
    } catch (error) {
      logger.error('Logout error', error, { service: 'auth' });
      throw error;
    } finally {
      await clearAuthCookie();
    }
  }

  /**
   * Get current authenticated user from token
   */
  async getCurrentUser(token?: string): Promise<User | null> {
    try {
      if (!token) {
        return null;
      }

      // Verify token
      const payload = await verifyToken(token);
      if (!payload || !payload.sub) {
        return null;
      }

      // Get fresh user data from database
      const user = await DatabaseManager.getUserById(payload.sub);
      return user;
    } catch (error) {
      logger.error('Get current user error', error, { service: 'auth' });
      return null;
    }
  }

  /**
   * Validate JWT token
   */
  async validateToken(
    token: string
  ): Promise<{ valid: boolean; userId?: string; error?: string }> {
    try {
      if (!token) {
        return { valid: false, error: 'No token provided' };
      }

      const payload = await verifyToken(token);

      if (!payload || !payload.sub) {
        return { valid: false, error: 'Invalid token' };
      }

      // Check if user still exists
      const user = await DatabaseManager.getUserById(payload.sub);
      if (!user) {
        return { valid: false, error: 'User no longer exists' };
      }

      return { valid: true, userId: payload.sub };
    } catch (error) {
      logger.error('Token validation error', error, { service: 'auth' });
      return { valid: false, error: 'Token validation failed' };
    }
  }

  /**
   * Change user password
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<AuthResult> {
    try {
      // Get user to verify current password
      const user = await DatabaseManager.getUserById(userId);
      if (!user) {
        return {
          success: false,
          error: 'User not found',
        };
      }

      // AUDIT FIX: Verify current password via Supabase Auth (the legacy
      // DatabaseManager.authenticateUser never actually verified passwords)
      const supabaseAuth = createAnonClient();
      const { error: authError } = await supabaseAuth.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (authError) {
        return {
          success: false,
          error: 'Current password is incorrect',
        };
      }

      // Validate new password strength
      const passwordValidation = DatabaseManager.isValidPassword(newPassword);
      if (!passwordValidation.valid) {
        return {
          success: false,
          error: passwordValidation.message,
        };
      }

      // Update password
      const success = await DatabaseManager.updateUserPassword(
        userId,
        newPassword
      );

      if (!success) {
        return {
          success: false,
          error: 'Failed to update password',
        };
      }

      return {
        success: true,
        user,
      };
    } catch (error) {
      logger.error('Change password error', error, { service: 'auth' });
      return {
        success: false,
        error: 'An unexpected error occurred while changing password',
      };
    }
  }

  /**
   * Update user profile
   */
  async updateProfile(
    userId: string,
    updates: Partial<Pick<User, 'first_name' | 'last_name' | 'phone'>>
  ): Promise<AuthResult> {
    try {
      const updatedUser = await DatabaseManager.updateUser(userId, updates);

      if (!updatedUser) {
        return {
          success: false,
          error: 'Failed to update profile',
        };
      }

      return {
        success: true,
        user: updatedUser,
      };
    } catch (error) {
      logger.error('Update profile error', error, { service: 'auth' });
      return {
        success: false,
        error: 'An unexpected error occurred while updating profile',
      };
    }
  }

  /**
   * Check if the application is running in production mode
   */
  isProduction(): boolean {
    return config.isProduction();
  }
}

// Export singleton instance
export const authManager = AuthManager.getInstance();
