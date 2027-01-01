import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { me } from '../../../design-system/mint-editorial';
import { styles } from '../theme/styles';
import type { SubscriptionStatus } from '../types';

/**
 * Current Plan summary card. Renders even when there's no active
 * subscription (shows "No Plan" / Inactive badge).
 * Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44f).
 */
export function CurrentPlanCard({
  currentPlan,
  trial,
  cancelling,
  onCancel,
}: {
  currentPlan: SubscriptionStatus['subscription'];
  trial: { active: boolean; daysRemaining: number } | null;
  cancelling: boolean;
  onCancel: () => void;
}) {
  return (
    <View style={styles.statusCard}>
      <Text style={styles.statusLabel}>Current Plan</Text>
      <View style={styles.statusRow}>
        <Text style={styles.planName}>
          {currentPlan?.planName || currentPlan?.planType || 'No Plan'}
        </Text>
        <Badge
          variant={currentPlan?.status === 'active' ? 'success' : 'warning'}
        >
          {currentPlan?.status || (trial?.active ? 'Trial' : 'Inactive')}
        </Badge>
      </View>
      {trial?.active && (
        <View style={styles.trialChip}>
          <Ionicons name='time-outline' size={14} color={me.accent} />
          <Text style={styles.trialText}>
            {trial.daysRemaining} days remaining in trial
          </Text>
        </View>
      )}
      {currentPlan?.billingCycle && typeof currentPlan.amount === 'number' && (
        <Text style={styles.periodText}>
          £{currentPlan.amount.toFixed(2)} {currentPlan.billingCycle}
        </Text>
      )}
      {currentPlan?.currentPeriodEnd && (
        <Text style={styles.periodText}>
          {currentPlan.cancelAtPeriodEnd
            ? 'Ends'
            : ['trial', 'trialing'].includes(currentPlan.status)
              ? 'First charge'
              : currentPlan.status === 'active'
                ? 'Renews'
                : 'Period ends'}{' '}
          on{' '}
          {new Date(currentPlan.currentPeriodEnd).toLocaleDateString('en-GB', {
            timeZone: 'Europe/London',
          })}
        </Text>
      )}
      {currentPlan &&
        ['active', 'trial', 'trialing', 'past_due'].includes(
          currentPlan.status
        ) &&
        !currentPlan.cancelAtPeriodEnd && (
          <Button
            variant='ghost'
            size='sm'
            onPress={onCancel}
            loading={cancelling}
            style={styles.cancelBtn}
          >
            Cancel Subscription
          </Button>
        )}
    </View>
  );
}
