import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { JOB_CATEGORIES } from './types';
import { me } from '../../../design-system/mint-editorial';

const CATEGORY_COLORS: Record<string, { iconColor: string; iconBg: string }> = {
  plumbing: {
    iconColor: me.brand2,
    iconBg: me.brandSoft,
  },
  electrical: { iconColor: me.warnFg, iconBg: me.warnBg },
  carpentry: {
    iconColor: me.warnFg,
    iconBg: me.warnBg,
  },
  painting: { iconColor: me.infoFg, iconBg: me.infoBg },
  roofing: {
    iconColor: me.brand2,
    iconBg: me.brandSoft,
  },
  landscaping: {
    iconColor: me.brand2,
    iconBg: me.brandSoft,
  },
  hvac: { iconColor: me.errFg, iconBg: me.errBg },
  general: {
    iconColor: me.ink2,
    iconBg: me.bg2,
  },
  cleaning: {
    iconColor: me.brand2,
    iconBg: me.brandSoft,
  },
  flooring: {
    iconColor: me.brand2,
    iconBg: me.brandSoft,
  },
};

interface Props {
  selectedCategory: string;
  onSelect: (id: string) => void;
}

export const WhatPanel: React.FC<Props> = ({ selectedCategory, onSelect }) => {
  const { width, fontScale } = useWindowDimensions();
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>What type of job do you need?</Text>
      <View style={styles.categoryGrid}>
        {JOB_CATEGORIES.map((cat) => {
          const colors = CATEGORY_COLORS[cat.id] ?? CATEGORY_COLORS.general;
          const isActive = selectedCategory === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              accessibilityRole='radio'
              accessibilityLabel={cat.label}
              accessibilityState={{ checked: isActive }}
              style={[
                styles.categoryCard,
                width / fontScale < 315 && styles.singleColumn,
                isActive && styles.categoryCardActive,
              ]}
              onPress={() => onSelect(cat.id)}
            >
              <View
                style={[
                  styles.iconContainer,
                  {
                    backgroundColor: colors?.iconBg ?? me.bg2,
                  },
                ]}
              >
                <Ionicons
                  name={cat.icon as keyof typeof Ionicons.glyphMap}
                  size={19}
                  color={colors?.iconColor ?? me.ink2}
                />
              </View>
              <Text
                style={[
                  styles.categoryLabel,
                  isActive && styles.categoryLabelActive,
                ]}
              >
                {cat.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  singleColumn: { flexBasis: '100%' },
  panel: { paddingTop: 20 },
  panelTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: me.ink,
    marginBottom: 16,
  },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  categoryCard: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: me.line,
    backgroundColor: me.surface,
    gap: 6,
  },
  categoryCardActive: { backgroundColor: me.brandSoft, borderColor: me.brand2 },
  iconContainer: {
    width: 30,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: me.ink2,
    flex: 1,
  },
  categoryLabelActive: { color: me.brand2, fontWeight: '700' },
});
