import React from 'react';
import { Pressable, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../design-system/mint-editorial';
export function WorkAction({
  label,
  onPress,
  icon = 'add',
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole='button'
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [s.action, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name={icon} size={19} color={me.mint} />
      <Text style={s.label}>{label}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  action: {
    minHeight: 46,
    flexDirection: 'row',
    gap: 7,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: me.forest,
  },
  label: { fontWeight: '700', color: me.surface, fontSize: 14, flexShrink: 1 },
});
