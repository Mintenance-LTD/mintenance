/**
 * MFA Security Screen
 *
 * Allows users to enable/disable multi-factor authentication
 * via TOTP authenticator app with recovery codes.
 *
 * @filesize Target: <200 lines
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Linking,
  Platform,
  Switch,
  ActivityIndicator,
  StatusBar,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ScreenHeader } from '../../components/shared';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { me } from '../../design-system/mint-editorial';

interface MFAStatus {
  readOnly?: boolean;
  enabled: boolean;
  method: string | null;
  enrolledAt: string | null;
}

interface EnrollResponse {
  qrCode: string;
  secret: string;
  recoveryCodes: string[];
}

export const MFASecurityScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [showRecoveryCodes, setShowRecoveryCodes] = useState(false);
  const [enrollData, setEnrollData] = useState<EnrollResponse | null>(null);

  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmDisable, setConfirmDisable] = useState(false);

  const {
    data: mfaStatus,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<MFAStatus>({
    queryKey: ['mfa-status', user?.id],
    retry: false,
    refetchOnMount: 'always',
    queryFn: async () => {
      try {
        const response = await mobileApiClient.get<{
          success: boolean;
          data: MFAStatus;
        }>('/api/auth/mfa/status');
        if (
          response?.success !== true ||
          typeof response.data?.enabled !== 'boolean'
        )
          throw new Error('Unable to load MFA status');
        return { ...response.data, readOnly: false };
      } catch (error) {
        // If recovery/device counts are unavailable, the signed-in user may
        // still see their own profile flag. Never use it to authorise changes.
        const code = (error as { statusCode?: number })?.statusCode;
        if (!user?.id || !code || code < 500 || code > 599) throw error;
        const { data, error: profileError } = await supabase
          .from('profiles')
          .select('id,mfa_enabled')
          .eq('id', user.id)
          .maybeSingle();
        if (
          profileError ||
          data?.id !== user.id ||
          typeof data.mfa_enabled !== 'boolean'
        )
          throw error;
        return {
          enabled: data.mfa_enabled,
          method: null,
          enrolledAt: null,
          readOnly: true,
        };
      }
    },
    enabled: !!user?.id,
  });

  const enrollMutation = useMutation({
    mutationFn: async () => {
      const response = await mobileApiClient.post<{
        success: boolean;
        data: { secret: string; qrCode: string; backupCodes: string[] };
      }>('/api/auth/mfa/enroll/totp', {});
      if (
        !response.success ||
        !response.data?.secret ||
        !Array.isArray(response.data.backupCodes)
      )
        throw new Error('Invalid enrollment response');
      return { ...response.data, recoveryCodes: response.data.backupCodes };
    },
    onSuccess: (data) => {
      setEnrollData(data);
      queryClient.invalidateQueries({ queryKey: ['mfa-status'] });
    },
    onError: () =>
      Alert.alert('Error', 'Failed to enable MFA. Please try again.'),
  });

  const disableMutation = useMutation({
    mutationFn: async () => {
      const response = await mobileApiClient.post<{ success: boolean }>(
        '/api/auth/mfa/disable',
        { password }
      );
      if (!response.success) throw new Error('Unable to disable MFA');
    },
    onSuccess: () => {
      setPassword('');
      setConfirmDisable(false);
      setEnrollData(null);
      setShowRecoveryCodes(false);
      queryClient.invalidateQueries({ queryKey: ['mfa-status'] });
      Alert.alert('Success', 'MFA has been disabled.');
    },
    onError: () =>
      Alert.alert('Error', 'Failed to disable MFA. Please try again.'),
  });

  const handleToggle = () => {
    if (!mfaStatus || mfaStatus.readOnly || isError) return;
    if (mfaStatus?.enabled) {
      setConfirmDisable(true);
    } else {
      enrollMutation.mutate();
    }
  };

  const verifyMutation = useMutation({
    mutationFn: async () => {
      const response = await mobileApiClient.post<{ success: boolean }>(
        '/api/auth/mfa/verify-enrollment',
        { token: code }
      );
      if (!response.success) throw new Error('Unable to verify MFA');
    },
    onSuccess: () => {
      setCode('');
      setShowRecoveryCodes(true);
      queryClient.invalidateQueries({ queryKey: ['mfa-status', user?.id] });
      Alert.alert('MFA enabled', 'Save your recovery codes in a safe place.');
    },
    onError: () =>
      Alert.alert('Verification failed', 'Check the code and try again.'),
  });
  const isMutating =
    enrollMutation.isPending ||
    disableMutation.isPending ||
    verifyMutation.isPending;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle='dark-content' backgroundColor={me.bg2} />
      <ScreenHeader
        title='MFA Security'
        showBack
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
      >
        {isLoading || !user?.id ? (
          <ActivityIndicator
            size='large'
            color={me.ink}
            style={{ marginTop: 40 }}
          />
        ) : isError || !mfaStatus || mfaStatus.readOnly ? (
          <View style={[styles.card, { padding: 20, gap: 14 }]}>
            <Ionicons name='shield-outline' color={me.brand} size={32} />
            <Text
              accessibilityRole='alert'
              style={{
                fontFamily: me.font.display,
                fontSize: 19,
                color: me.ink,
              }}
            >
              {mfaStatus?.readOnly && !isError
                ? mfaStatus.enabled
                  ? 'Two-factor authentication is on'
                  : 'Two-factor authentication is off'
                : 'Unable to load your security settings.'}
            </Text>
            <Text style={styles.bodyText}>
              {mfaStatus?.readOnly && !isError
                ? 'Your account status is read-only while security settings are unavailable.'
                : 'Try again or open your security settings on the Mintenance website.'}
            </Text>
            <TouchableOpacity
              accessibilityRole='button'
              disabled={isFetching}
              accessibilityLabel='Try again'
              onPress={() => void refetch()}
              style={{
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: me.forest,
                flexDirection: 'row',
                gap: 8,
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              {isFetching ? (
                <ActivityIndicator color={me.mint} />
              ) : (
                <Ionicons name='refresh' color={me.mint} size={18} />
              )}
              <Text style={{ color: me.surface, fontWeight: '700' }}>
                Try again
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole='link'
              style={{
                minHeight: 48,
                justifyContent: 'center',
                alignItems: 'center',
              }}
              onPress={() =>
                void Linking.openURL(
                  (
                    process.env.EXPO_PUBLIC_API_URL ||
                    'https://www.mintenance.co.uk'
                  ).replace(/\/$/, '') + '/settings/security/mfa'
                ).catch(() =>
                  Alert.alert(
                    'Unable to open Mintenance',
                    'Open Mintenance in a browser and go to your security settings.'
                  )
                )
              }
            >
              <Text style={{ fontWeight: '700', color: me.brand }}>
                Open security settings on web
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.row}>
                <View style={styles.rowLeft}>
                  <View
                    style={[styles.iconChip, { backgroundColor: '#EEF2FF' }]}
                  >
                    <Ionicons
                      name='shield-checkmark-outline'
                      size={18}
                      color='#6366F1'
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Two-Factor Authentication</Text>
                    <Text style={styles.sublabel}>
                      {mfaStatus?.enabled ? 'Enabled' : 'Disabled'}
                      {mfaStatus?.enrolledAt
                        ? ` since ${new Date(mfaStatus.enrolledAt).toLocaleDateString()}`
                        : ''}
                    </Text>
                  </View>
                </View>
                <Switch
                  accessibilityRole='switch'
                  accessibilityLabel='Two-factor authentication'
                  value={mfaStatus?.enabled ?? false}
                  onValueChange={handleToggle}
                  disabled={
                    isMutating ||
                    (!!enrollData && !mfaStatus?.enabled) ||
                    confirmDisable
                  }
                  trackColor={{
                    false: me.line,
                    true: me.ink,
                  }}
                  thumbColor={me.surface}
                />
              </View>
            </View>

            {confirmDisable && (
              <View style={styles.card}>
                <Text style={styles.bodyText}>
                  Confirm your password to disable MFA.
                </Text>
                <TextInput
                  accessibilityLabel='Current password'
                  secureTextEntry
                  value={password}
                  onChangeText={setPassword}
                  style={styles.secretBox}
                  autoCapitalize='none'
                />
                <TouchableOpacity
                  accessibilityRole='button'
                  disabled={isMutating || !password}
                  onPress={() => disableMutation.mutate()}
                  style={styles.row}
                >
                  <Text>Confirm disable</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole='button'
                  disabled={isMutating}
                  onPress={() => {
                    setPassword('');
                    setConfirmDisable(false);
                  }}
                  style={styles.row}
                >
                  <Text>Cancel</Text>
                </TouchableOpacity>
              </View>
            )}
            {enrollData && !mfaStatus?.enabled && (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Setup Instructions</Text>
                <Text style={styles.bodyText}>
                  1. Install an authenticator app (Google Authenticator, Authy,
                  etc.)
                </Text>
                <Text style={styles.bodyText}>
                  2. Add a new account using this secret key:
                </Text>
                <View style={styles.secretBox}>
                  <Text style={styles.secretText} selectable>
                    {enrollData.secret}
                  </Text>
                </View>
                <Text style={styles.bodyText}>
                  3. Enter the 6-digit code from your app to verify.
                </Text>
                <TextInput
                  accessibilityLabel='Authenticator code'
                  value={code}
                  onChangeText={setCode}
                  keyboardType='number-pad'
                  maxLength={6}
                  style={styles.secretBox}
                />
                <TouchableOpacity
                  accessibilityRole='button'
                  disabled={isMutating || !/^\d{6}$/.test(code)}
                  onPress={() => verifyMutation.mutate()}
                  style={styles.row}
                >
                  <Text>Verify and enable MFA</Text>
                </TouchableOpacity>
              </View>
            )}

            {enrollData?.recoveryCodes && (
              <View style={styles.card}>
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => setShowRecoveryCodes(!showRecoveryCodes)}
                  activeOpacity={0.7}
                >
                  <View style={styles.rowLeft}>
                    <View
                      style={[styles.iconChip, { backgroundColor: me.warnBg }]}
                    >
                      <Ionicons
                        name='key-outline'
                        size={18}
                        color={me.accent}
                      />
                    </View>
                    <Text style={styles.label}>Recovery Codes</Text>
                  </View>
                  <Ionicons
                    name={showRecoveryCodes ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={me.ink3}
                  />
                </TouchableOpacity>
                {showRecoveryCodes && enrollData?.recoveryCodes && (
                  <View style={styles.codesContainer}>
                    <Text style={styles.warningText}>
                      Save these codes in a safe place. Each can only be used
                      once.
                    </Text>
                    {enrollData.recoveryCodes.map((code, i) => (
                      <Text key={i} style={styles.codeText} selectable>
                        {code}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            )}

            <Text style={styles.footnote}>
              MFA adds an extra layer of security by requiring a verification
              code for protected account actions. Keep your recovery codes safe.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: me.bg2 },
  scrollView: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  card: {
    backgroundColor: me.surface,
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
    ...me.shadow.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 12 },
  iconChip: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 15, fontWeight: '500', color: me.ink },
  sublabel: { fontSize: 12, color: me.ink2, marginTop: 2 },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: me.ink,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 8,
  },
  bodyText: {
    fontSize: 13,
    color: me.ink2,
    lineHeight: 20,
    paddingHorizontal: 14,
    marginBottom: 6,
  },
  secretBox: {
    backgroundColor: me.bg2,
    borderRadius: 8,
    marginHorizontal: 14,
    marginVertical: 8,
    padding: 12,
  },
  secretText: {
    fontSize: 14,
    fontWeight: '600',
    color: me.ink,
    textAlign: 'center',
    letterSpacing: 1,
  },
  codesContainer: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: me.line,
  },
  warningText: { fontSize: 12, color: me.accent, marginVertical: 8 },
  codeText: {
    fontSize: 13,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
    color: me.ink,
    paddingVertical: 3,
  },
  footnote: {
    fontSize: 12,
    color: me.ink3,
    lineHeight: 18,
    paddingHorizontal: 4,
    marginTop: 8,
  },
});
