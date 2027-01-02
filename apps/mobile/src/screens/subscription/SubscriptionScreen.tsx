/**
 * SubscriptionScreen — current plan summary + role-specific plan
 * catalogue with subscribe / switch / cancel flows.
 *
 * Was a 664-line monolith. Split 2026-05-09 (AUDIT_PUNCH_LIST P2 #44f)
 * into typed plan data (`subscription/plans.ts`), React Query hooks
 * (`subscription/queries.ts`), the subscribe/cancel UI controllers
 * (`subscription/handleSubscribe.ts`), shared styles
 * (`subscription/styles.ts`), and 3 leaf components under
 * `subscription/components/`. Public behaviour preserved.
 */

import React, { useState } from 'react';
import { ScrollView, StatusBar, Text, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../contexts/AuthContext';
import { useNavigation } from '@react-navigation/native';
import { ScreenHeader } from '../../components/shared';
import { Button } from '../../components/ui/Button';
import { goBackSafe } from '../../navigation/hooks';
import { me } from '../../design-system/mint-editorial';

import { styles } from './theme/styles';
import { plansForRole } from './plans';
import {
  useCancelSubscriptionMutation,
  useSubscribeMutation,
  useSubscriptionStatusQuery,
} from './queries';
import {
  confirmCancelSubscription,
  handleSubscribePress,
} from './handleSubscribe';
import { CurrentPlanCard } from './components/CurrentPlanCard';
import { FoundingMemberCard } from './components/FoundingMemberCard';
import { PlanCard } from './components/PlanCard';
import { InlineError, InlineLoading } from './components/StatusInline';
import type {
  ProfileStackParamList,
  RootTabParamList,
} from '../../navigation/types';
import type { NavigationProp } from '@react-navigation/native';

export const SubscriptionScreen: React.FC<{
  route?: { params?: ProfileStackParamList['Subscription'] };
}> = ({ route }) => {
  const navigation = useNavigation<NavigationProp<RootTabParamList>>();
  const { user } = useAuth();
  const [selectedPlan] = useState<string | null>(null);

  const userRole = user?.role || 'homeowner';
  const agencySetup =
    userRole === 'homeowner' && route?.params?.focus === 'agency';
  const plans = plansForRole(userRole).filter(
    (plan) => !agencySetup || plan.id === 'agency'
  );

  const {
    data: status,
    isLoading,
    error: statusError,
    refetch: refetchStatus,
  } = useSubscriptionStatusQuery(userRole, user?.id);

  const subscribeMutation = useSubscribeMutation(user?.id);
  const cancelMutation = useCancelSubscriptionMutation();
  const refresh = () => {
    if (subscribeMutation.isPending) return;
    if (subscribeMutation.pendingVerification)
      subscribeMutation.retryVerification();
    else void refetchStatus();
  };

  const currentPlan = status?.subscription;
  // Early-access (founding-member) cohort: backend already grants the
  // top-tier feature set + 5% fee with no subscription, so suppress the
  // trial countdown and plan picker (mirrors web audit-89).
  const earlyAccess = !!status?.earlyAccess?.eligible;
  const agencyCovered =
    earlyAccess ||
    (currentPlan?.planType === 'agency' &&
      ['active', 'trial', 'trialing'].includes(currentPlan.status));
  const freeAccount =
    !currentPlan || ['basic', 'free'].includes(currentPlan.planType);
  const rawTrial = status?.trial;
  const trial =
    rawTrial && !earlyAccess
      ? {
          active: rawTrial.isTrialActive ?? rawTrial.active ?? false,
          daysRemaining: rawTrial.daysRemaining,
        }
      : null;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle='dark-content' backgroundColor={me.bg2} />
      <ScreenHeader
        title={agencySetup ? 'Agency plan' : 'Subscription'}
        showBack
        onBack={() =>
          agencySetup
            ? navigation.navigate('HomeTab')
            : goBackSafe(navigation, 'ProfileMain')
        }
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={refresh}
            tintColor={me.brand}
            colors={[me.brand]}
          />
        }
      >
        {isLoading ? (
          <InlineLoading />
        ) : statusError ? (
          <InlineError onRetry={refresh} />
        ) : (
          <>
            {agencySetup && (
              <Text style={styles.periodText}>
                {earlyAccess
                  ? 'Your founding membership already includes Agency access.'
                  : 'One Agency subscription covers the workspace. Invited staff can use it without buying their own plan.'}
              </Text>
            )}
            {earlyAccess && currentPlan && (currentPlan.amount ?? 0) > 0 && (
              <CurrentPlanCard
                currentPlan={currentPlan}
                trial={null}
                cancelling={cancelMutation.isPending}
                onCancel={() =>
                  confirmCancelSubscription(() => cancelMutation.mutate())
                }
              />
            )}
            {earlyAccess ? (
              <FoundingMemberCard
                role={status.role}
                platformFeePercent={status.platformFeePercent}
              />
            ) : (
              <>
                <CurrentPlanCard
                  currentPlan={currentPlan ?? null}
                  trial={trial}
                  cancelling={cancelMutation.isPending}
                  onCancel={() =>
                    confirmCancelSubscription(() => cancelMutation.mutate())
                  }
                />

                {subscribeMutation.pendingVerification && freeAccount ? (
                  <Button
                    onPress={subscribeMutation.retryVerification}
                    loading={subscribeMutation.isPending}
                  >
                    Check status
                  </Button>
                ) : (
                  <>
                    {!agencySetup && (
                      <Text style={styles.sectionTitle}>Available Plans</Text>
                    )}
                    {plans.map((plan) => (
                      <PlanCard
                        key={plan.id}
                        plan={plan}
                        isCurrent={
                          plan.id === 'free'
                            ? freeAccount
                            : currentPlan?.planType === plan.id &&
                              ['active', 'trial', 'trialing'].includes(
                                currentPlan.status
                              )
                        }
                        isSelected={agencySetup || selectedPlan === plan.id}
                        hasExistingSubscription={!freeAccount}
                        subscribing={subscribeMutation.isPending}
                        onSubscribe={() =>
                          handleSubscribePress({
                            plan,
                            showTrialOffer: freeAccount,
                            onSubscribe: (id) => subscribeMutation.mutate(id),
                          })
                        }
                      />
                    ))}
                  </>
                )}
              </>
            )}
            {agencySetup && agencyCovered && (
              <Button onPress={() => navigation.navigate('HomeTab')}>
                Continue to agency workspace
              </Button>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default SubscriptionScreen;
