import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { getPasswordStrengthBreakdown } from '../../services/auth/validators';
import { theme } from '../../theme';

interface PasswordStrengthBarProps {
  password: string;
  showGuidance?: boolean;
}

export const PasswordStrengthBar: React.FC<PasswordStrengthBarProps> = ({
  password,
  showGuidance = false,
}) => {
  if (!password && !showGuidance) return null;

  const breakdown = getPasswordStrengthBreakdown(password);
  const rules = Object.values(breakdown);
  const missing = [
    !breakdown.hasMinLength && '8 characters',
    !breakdown.hasUppercase && 'an uppercase letter',
    !breakdown.hasLowercase && 'a lowercase letter',
    !breakdown.hasNumber && 'a number',
    !breakdown.hasSpecial && 'a symbol from @$!%*?&',
  ].filter(Boolean);
  const met = rules.filter(Boolean).length;
  const complete = met === rules.length;
  const color = complete ? theme.colors.primaryDark : theme.colors.primary;

  const status = complete
    ? 'Format requirements met. We’ll check for breaches when you submit.'
    : `${met} of ${rules.length} password requirements met`;
  const hint = password
    ? `Still needed — ${missing.join(', ')}`
    : 'Use 8 or more characters with upper and lower case letters, a number and a symbol from @$!%*?&.';

  return (
    <View style={[styles.container, showGuidance && styles.stationary]}>
      <View style={styles.segmentsRow}>
        {rules.map((_, index) => (
          <View
            key={index}
            style={[
              styles.segment,
              { backgroundColor: index < met ? color : theme.colors.border },
            ]}
          />
        ))}
      </View>
      <Text
        accessibilityLabel={status}
        testID={
          complete ? 'password-format-ready' : 'password-format-incomplete'
        }
        accessibilityLiveRegion='polite'
        style={[styles.label, { color }]}
      >
        {status}
      </Text>
      {!complete && (
        <Text
          style={styles.hint}
          accessibilityLabel={hint}
          testID={password ? 'missing-password-requirements' : undefined}
        >
          {hint}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 6,
    marginBottom: 4,
  },
  stationary: { minHeight: 78, justifyContent: 'center' },
  segmentsRow: {
    flexDirection: 'row',
    gap: 4,
    marginBottom: 4,
  },
  segment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
    color: theme.colors.textPrimary,
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
  },
});
