import { me } from '../../../../design-system/mint-editorial';
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { styles } from '../theme/styles';
import { URGENCY_OPTIONS } from '../theme/templates';

/**
 * Urgency chip picker (Today / Tomorrow / This Week / Not Urgent).
 * Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44b).
 */
export function UrgencyGrid({
  urgency,
  onChange,
}: {
  urgency: string;
  onChange: (next: string) => void;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>How urgent is this?</Text>
      <View style={styles.urgencyGrid}>
        {URGENCY_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.value}
            accessibilityRole='radio'
            accessibilityState={{ checked: urgency === opt.value }}
            style={[
              styles.urgencyChip,
              {
                backgroundColor: me.bg,
                borderWidth: 1,
                borderColor: me.line,
                minHeight: 48,
              },
              urgency === opt.value && styles.urgencyChipActive,
            ]}
            accessibilityLabel={opt.label} onPress={() => onChange(opt.value)}
          >
            <Text
              style={[
                styles.urgencyText,
                {
                  flexShrink: 1,
                  color: urgency === opt.value ? me.brand2 : me.ink2,
                },
              ]}
            >
              {opt.label}
            </Text>
            {urgency === opt.value && (
              <Ionicons name='checkmark' size={16} color={me.brand} />
            )}
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}
