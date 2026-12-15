import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { getPasswordStrengthBreakdown } from '../../services/auth/validators';
import { theme } from '../../theme';

interface PasswordStrengthBarProps {
  password: string;
}

export const PasswordStrengthBar: React.FC<PasswordStrengthBarProps> = ({
  password,
}) => {
  if (!password) return null;

  const rules = Object.values(getPasswordStrengthBreakdown(password));
  const met = rules.filter(Boolean).length;
  const complete = met === rules.length;
  const color = complete ? theme.colors.primaryDark : theme.colors.primary;

  return (
    <View style={styles.container}>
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
        testID={
          complete ? 'password-format-ready' : 'password-format-incomplete'
        }
        accessibilityLiveRegion='polite'
        style={[styles.label, { color }]}
      >
        {complete
          ? 'Format requirements met. We’ll check for breaches when you submit.'
          : `${met} of ${rules.length} password requirements met`}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 6,
    marginBottom: 4,
  },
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
  label: {
    fontSize: 12,
    fontWeight: '500',
  },
});
