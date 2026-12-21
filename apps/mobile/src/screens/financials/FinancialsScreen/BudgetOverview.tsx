import React from 'react';
import { View, Text } from 'react-native';
import { styles } from './styles';

/** Payment totals do not establish a spending budget or available balance. */
export const BudgetOverview: React.FC = () => (
  <View style={styles.sectionCard}>
    <Text style={[styles.sectionTitle, { fontSize: 16, marginBottom: 6 }]}>
      How to read these figures
    </Text>
    <Text style={styles.budgetHint}>
      No spending budget is available here. These totals show payment records.
      The monthly figure uses the date a released record was created. Bank
      arrival dates may differ.
    </Text>
  </View>
);
