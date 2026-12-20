import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { me } from '../../../design-system/mint-editorial';

interface Props {
  stats?: { activeJobs?: number; todaysAppointments?: number } | null;
  onJobs?: () => void;
  onSchedule?: () => void;
}
// The monthly figure in this feed sums job budgets. The Finance tab owns released earnings.
export const TodayRow: React.FC<Props> = ({ stats, onJobs, onSchedule }) => {
  const visits = stats?.todaysAppointments;
  const active = stats?.activeJobs;
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable
          style={styles.cell}
          onPress={onSchedule}
          accessibilityRole='button'
          accessibilityHint='Open calendar'
        >
          <Text style={styles.value}>{visits ?? '—'}</Text>
          <Text style={styles.label}>
            {visits === 1 ? 'Visit today' : 'Visits today'}
          </Text>
        </Pressable>
        <View style={styles.divider} />
        <Pressable
          style={styles.cell}
          onPress={onJobs}
          accessibilityRole='button'
          accessibilityHint='Open your jobs'
        >
          <Text style={styles.value}>{active ?? '—'}</Text>
          <Text style={styles.label}>
            {active === 1 ? 'Active job' : 'Active jobs'}
          </Text>
        </Pressable>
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
    backgroundColor: me.forest,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: me.line,
    paddingVertical: 20,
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
    backgroundColor: '#FFFFFF40',
    marginVertical: 4,
  },
  value: {
    fontFamily: me.font.display,
    fontSize: 28,
    lineHeight: 32,
    color: me.surface,
    letterSpacing: me.displayTracking,
    marginBottom: 2,
  },
  label: {
    fontSize: 12,
    color: me.mint,
    fontWeight: '500',
  },
});

export default TodayRow;
