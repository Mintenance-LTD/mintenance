/** Authentication orchestration and current profile API contracts. */

import { AuthService, SignUpData } from '../AuthService';

// Import mocked modules for easier access
import { supabase } from '../../config/supabase';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { logger } from '../../utils/logger';
import { ServiceErrorHandler } from '../../utils/serviceErrorHandler';
import { resetRateLimit } from '../../middleware/RateLimiter';

// NetworkDiagnosticsService mock removed — the module was deleted in the
// bulk dead-code cleanup (commit 9f06a7ac) and AuthService no longer uses it.

// AuthService now delegates to standalone functions split out of the service
// on 2026-05-09. The biometric-restore path reads the current user via
// auth/profile-fetch (NOT AuthService.getCurrentUser). The restore test spies
// on that module's getCurrentUser inside its own describe block so the real
// implementation is preserved for the getCurrentUser unit tests.
import * as profileFetch from '../auth/profile-fetch';

jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(() => Promise.resolve()),
  getItem: jest.fn(() => Promise.resolve(null)),
  removeItem: jest.fn(() => Promise.resolve()),
  clear: jest.fn(() => Promise.resolve()),
  getAllKeys: jest.fn(() => Promise.resolve([])),
  multiSet: jest.fn(() => Promise.resolve()),
  multiGet: jest.fn(() => Promise.resolve([])),
  multiRemove: jest.fn(() => Promise.resolve()),
}));

// Mock supabase
jest.mock('../../config/supabase', () => ({
  supabaseUrl:'https://staging.example.invalid',
  supabase: {
    auth: {
      signUp: jest.fn(),
      signInWithPassword: jest.fn(),
      signOut: jest.fn(),
      getSession: jest.fn(),
      resetPasswordForEmail: jest.fn(),
      onAuthStateChange: jest.fn(),
      getUser: jest.fn(),
      setSession: jest.fn(),
      refreshSession: jest.fn(),
    },
    from: jest.fn(),
  },
}));

// Mock logger
jest.mock('../../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

// Mock ServiceErrorHandler
jest.mock('../../utils/serviceErrorHandler', () => ({
  ServiceErrorHandler: {
    executeOperation: jest.fn((operation) =>
      operation()
        .then((data) => ({ success: true, data }))
        .catch((error) => ({ success: false, error }))
    ),
    validateRequired: jest.fn(),
    validateEmail: jest.fn(),
    validatePassword: jest.fn(),
    handleDatabaseError: jest.fn((err) => err),
    handleNetworkError: jest.fn((err) => err),
  },
}));

// AuthService requires a completed password-breach check before calling
// Supabase. Keep this unit test focused on signup orchestration and prevent
// the check from reaching the network in the test runner.
jest.mock('../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: jest.fn(),
    put: jest.fn(),
    post: jest.fn().mockResolvedValue({
      checked: true,
      isBreached: false,
      occurrences: null,
    }),
  },
}));

/**
 * Build a genuinely base64url-decodable JWT (header.payload.signature) so the
 * real decodeJWTPayload in auth/jwt.ts can parse the claims. validateToken no
 * longer has a patchable static decodeJWTPayload method.
 */
function makeJwt(payload: Record<string, unknown>): string {
  const b64 = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`;
}

describe('AuthService', () => {
  const mockUser = {
    id: 'user-123',
    email: 'test@example.com',
    user_metadata: {
      first_name: 'John',
      last_name: 'Doe',
      role: 'homeowner',
    },
    created_at: '2025-01-15T10:00:00Z',
  };

  const mockSession = {
    access_token: 'mock-access-token',
    refresh_token: 'mock-refresh-token',
    user: mockUser,
  };

  const mockUserProfile = {
    id: 'user-123',
    email: 'test@example.com',
    first_name: 'John',
    last_name: 'Doe',
    role: 'homeowner',
    created_at: '2025-01-15T10:00:00Z',
    updated_at: '2025-01-15T10:00:00Z',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    resetRateLimit('auth_register', 'newuser@example.com');
    (mobileApiClient.post as jest.Mock).mockReset().mockResolvedValue({ checked: true, isBreached: false, authUrl:'https://staging.example.invalid',ticket: 'Mw1!' + 'a'.repeat(64) });
  });

  describe('signUp', () => {
    const signUpData: SignUpData = {
      email: 'newuser@example.com',
      password: 'SecurePass123!',
      firstName: 'Jane',
      lastName: 'Smith',
      role: 'contractor',
    };

    it.each([
      { checked: true, isBreached: false, authUrl:'https://staging.example.invalid',mode:'compatibility',ticket:'Mw1!'+'a'.repeat(64) },
      { checked: true, isBreached: false, authUrl:'https://other.invalid',mode:'compatibility' },
      { checked: false, isBreached: false, authUrl:'https://staging.example.invalid',mode:'compatibility' },
      { checked: true, isBreached: true },
      { checked: false, isBreached: false },
      { isBreached: false },
      { checked: true, isBreached: false },
      { checked: true, isBreached: false, authUrl:'https://staging.example.invalid',ticket: 'invalid' },
      { checked: true, isBreached: false, authUrl:'https://different.example.invalid',ticket:'Mw1!'+'a'.repeat(64) },
    ])(
      'does not create an account for an unsafe or unchecked password: %j',
      async (result) => {
        (mobileApiClient.post as jest.Mock).mockResolvedValueOnce(result);
        await expect(AuthService.signUp(signUpData)).rejects.toThrow();
        expect(supabase.auth.signUp).not.toHaveBeenCalled();
      }
    );

    it('does not create an account when the security check is unavailable', async () => {
      (mobileApiClient.post as jest.Mock).mockRejectedValueOnce(
        new Error('offline')
      );
      await expect(AuthService.signUp(signUpData)).rejects.toThrow(
        'Please try again shortly'
      );
      expect(supabase.auth.signUp).not.toHaveBeenCalled();
    });

    it('uses the checked input only for explicit same-project compatibility',async()=>{
      (mobileApiClient.post as jest.Mock).mockResolvedValueOnce({checked:true,isBreached:false,authUrl:'https://staging.example.invalid',mode:'compatibility'});
      (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({data:{user:mockUser,session:mockSession},error:null});
      await AuthService.signUp(signUpData);
      expect(supabase.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({password:signUpData.password}));
    });

    it.each(['homeowner', 'contractor'] as const)(
      'sends agency setup preferences only for homeowners and never grants membership (%s)',
      async (role) => {
        jest.mocked(supabase.auth.signUp).mockResolvedValueOnce({
          data: { user: null, session: null },
          error: null,
        });
        await AuthService.signUp({
          ...signUpData,
          role,
          termsVersion: 'test-version',
          termsAccepted: true,
          agency: { companyName: '  Test Lettings  ', propertyCount: 42 },
        });
        const request = jest.mocked(supabase.auth.signUp).mock.calls[0]![0];
        expect(request.options?.data).toEqual({
          first_name: 'Jane',
          last_name: 'Smith',
          full_name: 'Jane Smith',
          role,
          terms_accepted: true,
          terms_version: 'test-version',
          ...(role === 'homeowner' && {
            agency_name: 'Test Lettings',
            agency_portfolio_size: 42,
          }),
        });
      }
    );

    it('should sign up a new user successfully', async () => {
      const mockAuthResponse = {
        data: {
          user: mockUser,
          session: mockSession,
        },
        error: null,
      };

      (supabase.auth.signUp as jest.Mock).mockResolvedValue(mockAuthResponse);

      const result = await AuthService.signUp(signUpData);

      expect(supabase.auth.signUp).toHaveBeenCalledWith({
        email: signUpData.email,
        password: 'Mw1!' + 'a'.repeat(64),
        options: {
          data: {
            first_name: signUpData.firstName,
            last_name: signUpData.lastName,
            role: signUpData.role,
            full_name: 'Jane Smith',
          },
        },
      });

      expect(result).toEqual(mockAuthResponse.data);
    });

    it('forwards a provided phone (trimmed) in the signup metadata for handle_new_user', async () => {
      // 2026-07-26 audit: this chain (wizard -> signUp options.data.phone
      // -> handle_new_user trigger -> profiles.phone) had no test, and a
      // stale comment claimed it didn't exist. Pin it.
      // Distinct email: the real checkRateLimit('auth_register') allows
      // only 3 attempts/min per email and the other signUp tests use
      // signUpData.email.
      const phoneEmail = 'phone-forwarding@example.com';
      (supabase.auth.signUp as jest.Mock).mockResolvedValue({
        data: { user: mockUser, session: mockSession },
        error: null,
      });

      await AuthService.signUp({
        ...signUpData,
        email: phoneEmail,
        phone: ' 07984 596545 ',
      });

      expect(supabase.auth.signUp).toHaveBeenCalledWith({
        email: phoneEmail,
        password: 'Mw1!' + 'a'.repeat(64),
        options: {
          data: {
            first_name: signUpData.firstName,
            last_name: signUpData.lastName,
            role: signUpData.role,
            full_name: 'Jane Smith',
            phone: '07984 596545',
          },
        },
      });
    });

    it('should throw error when sign up fails', async () => {
      const error = new Error('Email already registered');
      (supabase.auth.signUp as jest.Mock).mockResolvedValue({
        data: null,
        error,
      });

      await expect(AuthService.signUp(signUpData)).rejects.toThrow(
        'Unable to sign in right now. Please try again.'
      );
    });

    it('explains a rejected password without sending it to Auth', async () => {
      (mobileApiClient.post as jest.Mock).mockRejectedValueOnce({
        message: 'Password should not contain sequential characters',
      });
      await expect(AuthService.signUp(signUpData)).rejects.toThrow(/avoid sequences/);
      expect(supabase.auth.signUp).not.toHaveBeenCalled();
    });

    it('should validate all required fields', async () => {
      const mockAuthResponse = {
        data: { user: mockUser, session: mockSession },
        error: null,
      };
      (supabase.auth.signUp as jest.Mock).mockResolvedValue(mockAuthResponse);

      await AuthService.signUp(signUpData);

      // AuthService.signUp uses ServiceErrorHandler.validateRequired for each
      // field + local helpers (validateEmailFormat / validatePasswordStrength),
      // NOT ServiceErrorHandler.validateEmail/validatePassword.
      expect(ServiceErrorHandler.validateRequired).toHaveBeenCalledWith(
        signUpData.email,
        'Email',
        expect.any(Object)
      );
      expect(ServiceErrorHandler.validateRequired).toHaveBeenCalledWith(
        signUpData.password,
        'Password',
        expect.any(Object)
      );
      expect(ServiceErrorHandler.validateRequired).toHaveBeenCalledWith(
        signUpData.firstName,
        'First name',
        expect.any(Object)
      );
      expect(ServiceErrorHandler.validateRequired).toHaveBeenCalledWith(
        signUpData.lastName,
        'Last name',
        expect.any(Object)
      );
    });
  });

  describe('signIn', () => {
    it('should sign in user successfully with profile', async () => {
      const mockAuthResponse = {
        data: {
          user: mockUser,
          session: mockSession,
        },
        error: null,
      };

      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue(
        mockAuthResponse
      );

      const mockFrom = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({
          data: mockUserProfile,
          error: null,
        }),
      };
      (supabase.from as jest.Mock).mockReturnValue(mockFrom);

      const result = await AuthService.signIn(
        'test@example.com',
        'password123'
      );

      expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'password123',
      });

      expect(supabase.from).toHaveBeenCalledWith('profiles');
      expect(mockFrom.select).toHaveBeenCalled();
      expect(mockFrom.eq).toHaveBeenCalledWith('id', mockUser.id);

      expect(result.user).toEqual({
        ...mockUserProfile,
        firstName: mockUserProfile.first_name,
        lastName: mockUserProfile.last_name,
        createdAt: mockUserProfile.created_at,
      });
      expect(result.session).toEqual(mockSession);
    });

    it('should return fallback user data when profile fetch fails', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({
        data: { user: mockUser, session: mockSession },
        error: null,
      });
      (supabase.from as jest.Mock).mockReturnValue({
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({
          data: null,
          error: new Error('Profile unavailable'),
        }),
      });
      const result = await AuthService.signIn(
        'test@example.com',
        'password123'
      );
      expect(result.user).toMatchObject({
        id: mockUser.id,
        email: mockUser.email,
      });
      expect(result.session).toEqual(mockSession);
    });

    it('should handle authentication errors', async () => {
      const error = new Error('Invalid credentials');
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({
        data: null,
        error,
      });

      await expect(
        AuthService.signIn('test@example.com', 'wrong')
      ).rejects.toThrow('Unable to sign in right now. Please try again.');
    });

    it('should handle network errors specially', async () => {
      const error = new Error('Network request failed');
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({
        data: null,
        error,
      });

      await expect(
        AuthService.signIn('test@example.com', 'password')
      ).rejects.toThrow('Network request failed');

      expect(ServiceErrorHandler.handleNetworkError).toHaveBeenCalledWith(
        error,
        expect.any(Object)
      );
    });
  });

  describe('signOut', () => {
    it('should sign out successfully', async () => {
      (supabase.auth.signOut as jest.Mock).mockResolvedValue({
        error: null,
      });

      await AuthService.signOut();

      expect(supabase.auth.signOut).toHaveBeenCalled();
    });

    it('should throw error when sign out fails', async () => {
      const error = new Error('Sign out failed');
      (supabase.auth.signOut as jest.Mock).mockResolvedValue({
        error,
      });

      await expect(AuthService.signOut()).rejects.toThrow('Sign out failed');
    });
  });

  describe('getCurrentUser', () => {
    it('should get current user with profile successfully', async () => {
      (supabase.auth.getSession as jest.Mock).mockResolvedValue({
        data: { session: mockSession },
      });
      (mobileApiClient.get as jest.Mock).mockResolvedValue({
        profile: mockUserProfile,
      });
      const result = await AuthService.getCurrentUser();
      expect(mobileApiClient.get).toHaveBeenCalledWith('/api/users/profile');
      expect(supabase.from).not.toHaveBeenCalled();
      expect(result).toEqual({
        ...mockUserProfile,
        firstName: mockUserProfile.first_name,
        lastName: mockUserProfile.last_name,
        createdAt: mockUserProfile.created_at,
      });
    });

    it('should return null when no session exists', async () => {
      (supabase.auth.getSession as jest.Mock).mockResolvedValue({
        data: { session: null },
      });

      const result = await AuthService.getCurrentUser();

      expect(result).toBeNull();
      expect(supabase.from).not.toHaveBeenCalled();
    });

    it('should return fallback user when profile fetch fails', async () => {
      (supabase.auth.getSession as jest.Mock).mockResolvedValue({
        data: { session: mockSession },
      });
      (mobileApiClient.get as jest.Mock).mockRejectedValue(
        new Error('Offline')
      );
      const result = await AuthService.getCurrentUser();
      expect(mobileApiClient.get).toHaveBeenCalledWith('/api/users/profile');
      expect(result).toMatchObject({ id: mockUser.id, email: mockUser.email });
      expect(supabase.from).not.toHaveBeenCalled();
    });

    it('should handle errors gracefully and return null', async () => {
      (supabase.auth.getSession as jest.Mock).mockRejectedValue(
        new Error('Session error')
      );

      const result = await AuthService.getCurrentUser();

      expect(result).toBeNull();
      expect(logger.error).toHaveBeenCalledWith(
        'Error fetching current user:',
        expect.any(Error)
      );
    });
  });

  describe('getCurrentSession', () => {
    it('should get current session successfully', async () => {
      (supabase.auth.getSession as jest.Mock).mockResolvedValue({
        data: { session: mockSession },
      });

      const result = await AuthService.getCurrentSession();

      expect(supabase.auth.getSession).toHaveBeenCalled();
      expect(result).toEqual(mockSession);
    });

    it('should return null when no session exists', async () => {
      (supabase.auth.getSession as jest.Mock).mockResolvedValue({
        data: { session: null },
      });

      const result = await AuthService.getCurrentSession();

      expect(result).toBeNull();
    });
  });

  describe('updateUserProfile', () => {
    it('should update user profile successfully', async () => {
      const updates = { first_name: 'Jane', last_name: 'Updated' };
      (mobileApiClient.put as jest.Mock).mockResolvedValue({
        success: true,
        profile: { ...mockUserProfile, ...updates },
      });
      const result = await AuthService.updateUserProfile('user-123', updates);
      expect(mobileApiClient.put).toHaveBeenCalledWith(
        '/api/users/profile',
        updates
      );
      expect(supabase.from).not.toHaveBeenCalled();
      expect(result).toEqual({ ...mockUserProfile, ...updates });
    });

    it('should validate email format before updating', async () => {
      const updates = {
        email: 'invalid-email',
      };

      await expect(
        AuthService.updateUserProfile('user-123', updates)
      ).rejects.toThrow('Invalid email format');

      expect(supabase.from).not.toHaveBeenCalled();
    });

    it('should throw error when update fails', async () => {
      (mobileApiClient.put as jest.Mock).mockRejectedValue(
        new Error('Update failed')
      );
      await expect(
        AuthService.updateUserProfile('user-123', { first_name: 'Test' })
      ).rejects.toThrow('Update failed');
      expect(supabase.from).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    it('should reset password successfully', async () => {
      (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValue({
        error: null,
      });

      const previous = process.env.EXPO_PUBLIC_API_URL;
      try {
        process.env.EXPO_PUBLIC_API_URL = 'https://staging.example.invalid';
        await AuthService.resetPassword('test@example.com');
        expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
          'test@example.com', { redirectTo: 'https://staging.example.invalid/reset-password' }
        );
      } finally {
        if (previous === undefined) delete process.env.EXPO_PUBLIC_API_URL;
        else process.env.EXPO_PUBLIC_API_URL = previous;
      }
    });

    it('should validate email format', async () => {
      await expect(AuthService.resetPassword('invalid-email')).rejects.toThrow(
        'Please enter a valid email address'
      );

      expect(supabase.auth.resetPasswordForEmail).not.toHaveBeenCalled();
    });

    it('should throw error for empty email', async () => {
      await expect(AuthService.resetPassword('')).rejects.toThrow(
        'Please enter a valid email address'
      );
    });

    it('should handle network errors with user-friendly message', async () => {
      const error = new Error('Network request failed');
      (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValue({
        error,
      });

      await expect(
        AuthService.resetPassword('test@example.com')
      ).rejects.toThrow(
        'Network connection failed. Please check your internet connection and try again.'
      );
    });

    it('should handle invalid email errors', async () => {
      const error = new Error('Invalid email');
      (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValue({
        error,
      });

      await expect(
        AuthService.resetPassword('test@example.com')
      ).rejects.toThrow('Please enter a valid email address.');
    });

    it('should handle generic errors', async () => {
      const error = new Error('Something went wrong');
      (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValue({
        error,
      });

      await expect(
        AuthService.resetPassword('test@example.com')
      ).rejects.toThrow('Password reset failed: Something went wrong');
    });
  });

  describe('onAuthStateChange', () => {
    it('should subscribe to auth state changes', () => {
      const mockCallback = jest.fn();
      const mockUnsubscribe = jest.fn();

      (supabase.auth.onAuthStateChange as jest.Mock).mockReturnValue({
        unsubscribe: mockUnsubscribe,
      });

      const subscription = AuthService.onAuthStateChange(mockCallback);

      expect(supabase.auth.onAuthStateChange).toHaveBeenCalledWith(
        expect.any(Function)
      );

      // Simulate auth state change
      const authHandler = (supabase.auth.onAuthStateChange as jest.Mock).mock
        .calls[0][0];
      authHandler('SIGNED_IN', mockSession);

      // Re-enabled 2026-07-02: AuthService forwards the full (event, session)
      // pair from supabase.auth.onAuthStateChange — the old assertion expected
      // the legacy session-only signature.
      expect(mockCallback).toHaveBeenCalledWith('SIGNED_IN', mockSession);
      expect(subscription.unsubscribe).toBe(mockUnsubscribe);
    });
  });

  describe('validateToken', () => {
    it('should validate a valid token', async () => {
      const token = makeJwt({
        exp: Math.floor(Date.now() / 1000) + 3600, // expires in 1 hour
        iss: 'https://supabase.io',
      });

      (supabase.auth.getUser as jest.Mock).mockResolvedValue({
        data: { user: mockUser },
        error: null,
      });

      const result = await AuthService.validateToken(token);

      expect(result).toEqual({
        valid: true,
        userId: mockUser.id,
      });

      expect(supabase.auth.getUser).toHaveBeenCalledWith(token);
    });

    it('should reject invalid token format', async () => {
      const result = await AuthService.validateToken('invalid-token');

      expect(result).toEqual({
        valid: false,
        error: 'Invalid token format',
      });

      expect(supabase.auth.getUser).not.toHaveBeenCalled();
    });

    it('should reject empty token', async () => {
      const result = await AuthService.validateToken('');

      expect(result).toEqual({
        valid: false,
        error: 'No token provided',
      });
    });

    it('should reject expired token', async () => {
      const token = makeJwt({
        exp: Math.floor(Date.now() / 1000) - 3600, // expired 1 hour ago
        iss: 'https://supabase.io',
      });

      (supabase.auth.getUser as jest.Mock).mockResolvedValue({
        data: { user: mockUser },
        error: null,
      });

      const result = await AuthService.validateToken(token);

      expect(result).toEqual({
        valid: false,
        error: 'Token expired',
      });
    });

    it('should handle validation errors', async () => {
      const token = 'header.payload.signature';

      (supabase.auth.getUser as jest.Mock).mockRejectedValue(
        new Error('Validation failed')
      );

      const result = await AuthService.validateToken(token);

      expect(result).toEqual({
        valid: false,
        error: 'Token validation failed',
      });
    });
  });

  describe('restoreSessionFromBiometricTokens', () => {
    // restoreSessionFromBiometricTokens (auth/biometric-restore.ts) calls the
    // standalone validateToken (auth/jwt) and getCurrentUser (auth/profile-fetch)
    // directly — NOT via the AuthService statics — so drive those via a real
    // decodable access token + the mocked profile-fetch module.
    const tokens = {
      accessToken: makeJwt({
        sub: 'user-123',
        exp: Math.floor(Date.now() / 1000) + 3600,
        iss: 'https://supabase.io',
      }),
      refreshToken: 'refresh-token',
    };

    it('should restore session successfully', async () => {
      // validateToken -> supabase.auth.getUser returns matching user
      (supabase.auth.getUser as jest.Mock).mockResolvedValue({
        data: { user: mockUser },
        error: null,
      });

      (supabase.auth.setSession as jest.Mock).mockResolvedValue({
        data: { session: mockSession },
        error: null,
      });

      const getUserSpy = jest
        .spyOn(profileFetch, 'getCurrentUser')
        .mockResolvedValue({
          ...mockUserProfile,
          firstName: mockUserProfile.first_name,
          lastName: mockUserProfile.last_name,
          createdAt: mockUserProfile.created_at,
        } as never);

      const result =
        await AuthService.restoreSessionFromBiometricTokens(tokens);

      expect(supabase.auth.setSession).toHaveBeenCalledWith({
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
      });

      expect(result.user.id).toBe(mockUser.id);
      expect(result.session).toBe(mockSession);

      getUserSpy.mockRestore();
    });

    it('should throw error when refresh token is missing', async () => {
      await expect(
        AuthService.restoreSessionFromBiometricTokens({
          accessToken: 'token',
          refreshToken: '',
        })
      ).rejects.toThrow(
        'We could not restore your session. Please sign in with your password.'
      );
    });

    it('should throw error when token validation fails', async () => {
      // supabase.auth.getUser errors -> validateToken returns invalid
      (supabase.auth.getUser as jest.Mock).mockResolvedValue({
        data: { user: null },
        error: { message: 'Invalid token' },
      });

      await expect(
        AuthService.restoreSessionFromBiometricTokens(tokens)
      ).rejects.toThrow(
        'Unable to restore session from biometric credentials.'
      );

      expect(logger.warn).toHaveBeenCalledWith(
        'Biometric token validation failed',
        expect.any(Object)
      );
    });
  });

  describe('refreshToken', () => {
    it('should refresh token successfully', async () => {
      const refreshedSession = {
        ...mockSession,
        access_token: 'new-access-token',
      };

      (supabase.auth.refreshSession as jest.Mock).mockResolvedValue({
        data: { session: refreshedSession },
        error: null,
      });

      const result = await AuthService.refreshToken();

      expect(supabase.auth.refreshSession).toHaveBeenCalled();
      expect(result).toEqual({ session: refreshedSession });
    });

    it('should throw error when refresh fails', async () => {
      const error = new Error('Refresh failed');
      (supabase.auth.refreshSession as jest.Mock).mockResolvedValue({
        data: null,
        error,
      });

      await expect(AuthService.refreshToken()).rejects.toThrow(
        'Refresh failed'
      );
    });
  });

  describe('isAuthenticated', () => {
    it('should return true when authenticated', async () => {
      const originalGetSession = AuthService.getCurrentSession;
      AuthService.getCurrentSession = jest.fn().mockResolvedValue(mockSession);

      const result = await AuthService.isAuthenticated();

      expect(result).toBe(true);

      AuthService.getCurrentSession = originalGetSession;
    });

    it('should return false when not authenticated', async () => {
      const originalGetSession = AuthService.getCurrentSession;
      AuthService.getCurrentSession = jest.fn().mockResolvedValue(null);

      const result = await AuthService.isAuthenticated();

      expect(result).toBe(false);

      AuthService.getCurrentSession = originalGetSession;
    });

    it('should return false when session has no access token', async () => {
      const originalGetSession = AuthService.getCurrentSession;
      AuthService.getCurrentSession = jest.fn().mockResolvedValue({
        refresh_token: 'refresh',
        // No access_token
      });

      const result = await AuthService.isAuthenticated();

      expect(result).toBe(false);

      AuthService.getCurrentSession = originalGetSession;
    });
  });
});
