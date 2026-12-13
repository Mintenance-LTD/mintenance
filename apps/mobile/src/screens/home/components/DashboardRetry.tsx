import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../../design-system/mint-editorial';

export function DashboardRetry({
  section,
  onRetry,
}: {
  section: string;
  onRetry: () => void;
}) {
  return (
    <TouchableOpacity
      accessibilityRole='button'
      accessibilityLabel={`Retry loading ${section}`}
      onPress={onRetry}
      style={styles.row}
    >
      <Ionicons
        accessible={false}
        name='cloud-offline-outline'
        color={me.warnFg}
        size={20}
      />
      <Text style={styles.message} accessibilityLiveRegion='polite'>
        Couldn’t update {section}.
      </Text>
      <Text style={styles.action}>Retry</Text>
      <Ionicons accessible={false} name='refresh' color={me.warnFg} size={17} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    backgroundColor: me.warnBg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    marginHorizontal: 16,
    marginVertical: 8,
    borderRadius: 12,
  },
  message: { flex: 1, color: me.warnFg, fontSize: 14 },
  action: { fontSize: 14, fontWeight: '700', color: me.warnFg },
});
