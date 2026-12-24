import {
  setOutboxAccount,
  currentLease,
} from '../services/offline/outboxSession';
import { ActivityIndicator, Modal, Text, View } from 'react-native';
import { me } from '../design-system/mint-editorial';
import { BiometricService } from '../services/BiometricService';
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
} from 'react';
import { AuthService } from '../services/AuthService';
import type { User } from '@mintenance/types';
import { logger } from '../utils/logger';
import { setUserContext } from '../utils/sentryUtils';
import { useBiometricAuth } from '../hooks/useBiometricAuth';

import type { Session } from '@supabase/supabase-js';
import type {
  AuthContextType,
  AuthProviderProps,
  AuthSession,
} from './auth-types';
import {
  clearAppCachesOnLogout,
  saveSessionToSecureStore,
  clearSessionFromSecureStore,
} from './auth-session-manager';
import {
  restoreSession,
  performSignIn,
  performSignUp,
  performSignOut,
  performUpdateProfile,
  initializePushNotifications,
} from './auth-actions';

// Re-export types so existing consumers keep working
export type { AuthContextType } from './auth-types';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);

  useLayoutEffect(() => {
    const lease = setOutboxAccount(user?.id ?? null);
    if (!lease) return;
    void import('../services/OfflineManager')
      .then(({ OfflineManager }) => OfflineManager.activate(lease))
      .then(async () => {
        if (currentLease() !== lease) return;
        const { drainLegacySqliteQueue } =
          await import('../services/offline/LegacyQueueDrain');
        if (currentLease() === lease) await drainLegacySqliteQueue(lease.owner);
      })
      .catch(() => logger.warn('Offline recovery unavailable'));
    return () => {
      if (currentLease()?.owner === lease.owner) setOutboxAccount(null);
    };
  }, [user?.id]);

  const biometricAuth = useBiometricAuth();
  const { checkBiometricAvailability } = biometricAuth;
  const dispatch = useMemo(() => ({ setUser, setSession, setLoading }), []);

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;

    const initialize = async (): Promise<void> => {
      if (mounted) {
        await restoreSession(dispatch);
        await checkBiometricAvailability();
      }

      const subscription = AuthService.onAuthStateChange(
        async (event: string, newSession: unknown) => {
          if (!mounted) return;
          logger.info('[AUTH] Auth state changed:', {
            event,
            hasSession: !!newSession,
          });

          if (event === 'TOKEN_REFRESHED' && newSession) {
            setSession(newSession as AuthSession);
            await saveSessionToSecureStore(newSession);
            const refreshed = newSession as {
              refresh_token?: string;
              user?: { email?: string };
            };
            if (refreshed.refresh_token && refreshed.user?.email) {
              await BiometricService.updateStoredRefreshToken(
                refreshed.refresh_token,
                refreshed.user.email
              );
            }
          }

          if (event === 'SIGNED_OUT') {
            setOutboxAccount(null);
            setUser(null);
            setSession(null);
            setUserContext(null);
            // Session expiry and local revocation can skip performSignOut.
            await Promise.all([
              clearSessionFromSecureStore(),
              clearAppCachesOnLogout(),
            ]);
          }

          if (event === 'SIGNED_IN' && newSession) {
            const currentUser = await AuthService.getCurrentUser();
            setUser(currentUser);
            setSession(newSession as AuthSession);
            setUserContext(currentUser);
            await saveSessionToSecureStore(newSession);
          }
        }
      );

      unsubscribe = () => {
        subscription?.data?.subscription?.unsubscribe();
      };
    };

    initialize().catch((error) => {
      if (mounted) logger.error('Failed to initialize auth:', error);
    });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [dispatch, checkBiometricAvailability]);

  const signIn = useCallback(
    (email: string, password: string) =>
      performSignIn(email, password, dispatch, biometricAuth),
    [dispatch, biometricAuth]
  );

  const signUp = useCallback(
    (
      email: string,
      password: string,
      userData: {
        firstName: string;
        lastName: string;
        role: 'homeowner' | 'contractor';
        phone?: string;
      }
    ) => performSignUp(email, password, userData, dispatch, biometricAuth),
    [dispatch, biometricAuth]
  );

  const [signingOut, setSigningOut] = useState(false);
  const signOut = useCallback(async () => {
    setOutboxAccount(null);
    setSigningOut(true);
    try {
      await performSignOut(user, dispatch);
    } finally {
      setSigningOut(false);
    }
  }, [user, dispatch]);

  const updateProfile = useCallback(
    async (userData: Partial<User>) => {
      if (!user) throw new Error('User must be signed in to update profile');
      await performUpdateProfile(user.id, user.email ?? '', userData, dispatch);
    },
    [user, dispatch]
  );

  const refreshUser = useCallback(async () => {
    const currentUser = await AuthService.getCurrentUser();
    if (currentUser) {
      setUser(currentUser);
      setUserContext(currentUser);
    }
  }, []);

  const signInWithBiometrics = useCallback(async () => {
    setLoading(true);
    try {
      const result = await biometricAuth.signInWithBiometrics();
      if (result) {
        setUser(result.user);
        setUserContext(result.user);
        setSession(result.session as unknown as AuthSession | null);
        initializePushNotifications(result.user.id);
      }
    } finally {
      setLoading(false);
    }
  }, [biometricAuth]);

  const enableBiometric = useCallback(async () => {
    if (!user)
      throw new Error(
        'User must be signed in to enable biometric authentication'
      );

    let activeSession = session;
    if (!activeSession?.access_token || !activeSession?.refresh_token) {
      activeSession =
        (await AuthService.getCurrentSession()) as AuthSession | null;
      setSession(activeSession);
    }
    await biometricAuth.enableBiometric(
      user,
      activeSession as unknown as Session | null
    );
  }, [user, session, biometricAuth]);

  const value: AuthContextType = useMemo(
    () => ({
      user,
      session,
      loading,
      signIn,
      signUp,
      signOut,
      updateProfile,
      refreshUser,
      signInWithBiometrics,
      isBiometricAvailable: () => biometricAuth.isBiometricAvailable(),
      isBiometricEnabled: () => biometricAuth.isBiometricEnabled(),
      enableBiometric,
      disableBiometric: () => biometricAuth.disableBiometric(),
    }),
    [
      user,
      session,
      loading,
      signIn,
      signUp,
      signOut,
      updateProfile,
      refreshUser,
      signInWithBiometrics,
      enableBiometric,
      biometricAuth,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {signingOut && (
        <Modal
          visible={signingOut}
          transparent
          animationType='fade'
          onRequestClose={() => {}}
        >
          <View
            accessibilityViewIsModal
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(5,35,30,0.64)',
            }}
          >
            <View
              style={{
                padding: 24,
                backgroundColor: me.surface,
                borderRadius: 20,
                gap: 12,
              }}
            >
              <ActivityIndicator size='large' color={me.brand2} />
              <Text
                accessibilityLiveRegion='polite'
                style={{ fontWeight: '700', fontSize: 17, color: me.ink }}
              >
                Signing out…
              </Text>
            </View>
          </View>
        </Modal>
      )}
    </AuthContext.Provider>
  );
};
