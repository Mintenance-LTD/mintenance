import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../../design-system/mint-editorial';

interface Props {
  stats?: { activeJobs?: number; todaysAppointments?: number } | null;
}

/** Budgets on completed jobs do not represent expected payments. */
export const TodayRow: React.FC<Props> = ({ stats }) => {
  const scheduled = stats?.todaysAppointments;
  const active = stats?.activeJobs;
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.cell} accessible>
          <Ionicons
            accessible={false}
            name='calendar-outline'
            size={20}
            color={me.brand2}
          />
          <Text style={styles.value}>{scheduled ?? '—'}</Text>
          <Text style={styles.label}>Scheduled today</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.cell} accessible>
          <Ionicons
            accessible={false}
            name='clipboard-outline'
            size={20}
            color={me.brand2}
          />
          <Text style={styles.value}>{active ?? '—'}</Text>
          <Text style={styles.label}>
            {active === 1 ? 'Active job' : 'Active jobs'}
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 18,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: me.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: me.line,
    paddingVertical: 14,
    paddingHorizontal: 4,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  divider: {
    width: 1,
    backgroundColor: me.line,
    marginVertical: 4,
  },
  value: {
    fontFamily: me.font.display,
    fontSize: 28,
    lineHeight: 32,
    color: me.ink,
    letterSpacing: me.displayTracking,
    marginBottom: 2,
  },
  label: {
    fontSize: 12,
    color: me.ink2,
    textAlign: 'center',
    fontWeight: '500',
  },
});

export default TodayRow;
