import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORY_CONFIG, fmt } from './constants';
import { styles } from './styles';

interface CategoryData {
  category: string;
  amount: number;
  percentage: number;
}

interface SpendingBreakdownProps {
  totalSpent: number;
  categoryBreakdown: CategoryData[];
}

export const SpendingBreakdown: React.FC<SpendingBreakdownProps> = ({
  totalSpent,
  categoryBreakdown,
}) => {
  return (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>Spending Breakdown</Text>
      <Text style={styles.transactionDate}>{fmt(totalSpent)} released</Text>

      {categoryBreakdown.map((cat) => {
        const config = CATEGORY_CONFIG[cat.category] ??
          CATEGORY_CONFIG.general ?? {
            icon: 'construct-outline' as const,
            color: '#6B7280',
            label: 'General',
          };
        const barWidth = Math.max(0, Math.min(100, cat.percentage));
        return (
          <View key={cat.category} style={styles.categoryRow}>
            <View
              style={[
                styles.categoryIconWrap,
                { backgroundColor: `${config.color}18` },
              ]}
            >
              <Ionicons name={config.icon} size={16} color={config.color} />
            </View>
            <View style={styles.categoryInfo}>
              <View style={styles.categoryTopRow}>
                <Text style={styles.categoryName}>
                  {config.label} · {cat.percentage}%
                </Text>
                <Text style={styles.categoryAmount}>{fmt(cat.amount)}</Text>
              </View>
              <View style={styles.progressBarBg}>
                <View
                  style={[
                    styles.progressBarFill,
                    { width: `${barWidth}%`, backgroundColor: config.color },
                  ]}
                />
              </View>
            </View>
          </View>
        );
      })}

      {categoryBreakdown.length === 0 && (
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>No spending data yet</Text>
        </View>
      )}
    </View>
  );
};
