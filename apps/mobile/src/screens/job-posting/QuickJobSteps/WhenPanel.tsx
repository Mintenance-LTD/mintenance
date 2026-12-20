import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { URGENCY_OPTIONS } from './types';
import { me } from '../../../design-system/mint-editorial';

interface Props {
  selectedUrgency: string;
  onSelect: (urgency: string) => void;
}

export const WhenPanel: React.FC<Props> = ({ selectedUrgency, onSelect }) => (
  <View style={styles.panel}>
    <Text style={styles.panelTitle}>When do you need this done?</Text>
    <View style={styles.urgencyGrid}>
      {URGENCY_OPTIONS.map((opt) => (
        <TouchableOpacity
          key={opt.value}
          accessibilityRole='radio'
          accessibilityState={{ checked: selectedUrgency === opt.value }}
          style={[
            styles.urgencyChip,
            {
              backgroundColor: me.bg,
              borderWidth: 1,
              borderColor: me.line,
              minHeight: 48,
            },
            selectedUrgency === opt.value && styles.urgencyChipActive,
          ]}
          accessibilityLabel={opt.label}
            onPress={() => onSelect(opt.value)}
        >
          <Text
            style={[
              styles.urgencyText,
              {
                flexShrink: 1,
                color: selectedUrgency === opt.value ? me.brand2 : me.ink2,
              },
            ]}
          >
            {opt.label}
          </Text>
          {selectedUrgency === opt.value && (
            <Ionicons name='checkmark' size={16} color={me.brand} />
          )}
        </TouchableOpacity>
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  panel: { paddingTop: 20 },
  panelTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: me.ink,
    marginBottom: 16,
  },
  urgencyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  urgencyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
    minWidth: '46%',
    flex: 1,
  },
  urgencyChipActive: { backgroundColor: me.brandSoft, borderColor: me.brand },
  urgencyText: { fontSize: 15, fontWeight: '600' },
});
