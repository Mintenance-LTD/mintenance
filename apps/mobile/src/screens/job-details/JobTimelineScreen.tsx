/**
 * JobTimelineScreen - Full job lifecycle progress tracker
 * Shows status steps: Posted -> Bids -> Assigned -> Contract -> Payment -> In Progress -> Completed -> Review -> Paid
 */
import React from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useJobBids, useMyBidForJob } from '../../hooks/useJobs';
import {
  getJobTimelineStep,
  getJobTimelineMilestones,
} from './jobTimelineProgress';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ScreenHeader,
  LoadingSpinner,
  ErrorView,
} from '../../components/shared';
import { useJobDetailsViewModel } from './viewmodels/JobDetailsViewModel';
import type { JobsStackParamList } from '../../navigation/types';
import { me } from '../../design-system/mint-editorial';

type Props = {
  route: RouteProp<JobsStackParamList, 'JobTimeline'>;
  navigation: NativeStackNavigationProp<JobsStackParamList>;
};

const LIFECYCLE_STEPS = [
  {
    key: 'posted',
    label: 'Posted',
    icon: 'megaphone-outline' as const,
    description: 'Job listed for contractors',
  },
  {
    key: 'bids',
    label: 'Bids Received',
    icon: 'cash-outline' as const,
    description: 'Contractors bidding on job',
  },
  {
    key: 'assigned',
    label: 'Assigned',
    icon: 'person-outline' as const,
    description: 'Contractor selected',
  },
  {
    key: 'contract',
    label: 'Contract Signed',
    icon: 'document-text-outline' as const,
    description: 'Both parties signed',
  },
  {
    key: 'payment',
    label: 'Payment in Escrow',
    icon: 'shield-checkmark-outline' as const,
    description: 'Funds held securely',
  },
  {
    key: 'in_progress',
    label: 'In Progress',
    icon: 'hammer-outline' as const,
    description: 'Work underway',
  },
  {
    key: 'completed',
    label: 'Completed',
    icon: 'checkmark-circle-outline' as const,
    description: 'Work finished',
  },
  {
    key: 'review',
    label: 'Review & Approval',
    icon: 'star-outline' as const,
    description: 'Homeowner reviewing work',
  },
  {
    key: 'paid',
    label: 'Escrow released',
    icon: 'wallet-outline' as const,
    description: 'Released to earnings; bank payout follows separately',
  },
];

export const JobTimelineScreen: React.FC<Props> = ({ route, navigation }) => {
  const { jobId } = route.params;
  const viewModel = useJobDetailsViewModel(jobId);

  const { user } = useAuth();
  const owner =
    !!user?.id &&
    (viewModel.job?.homeowner_id === user.id ||
      viewModel.job?.payer_user_id === user.id);
  const contractor = !!user?.id && user.role === 'contractor' && !owner;
  const ownerBids = useJobBids(jobId, { enabled: owner });
  const personalBid = useMyBidForJob(jobId, { enabled: contractor });
  const hasBids =
    !!viewModel.job?.bids?.length ||
    (owner && Array.isArray(ownerBids.data) && ownerBids.data.length > 0) ||
    (contractor && !!personalBid.data);
  const disputed =
    viewModel.escrowStatus === 'disputed' ||
    viewModel.contractorWorkflow?.contractorAction?.kind === 'dispute' ||
    String(viewModel.job?.status) === 'disputed';
  if (
    viewModel.jobLoading ||
    (!viewModel.jobError &&
      viewModel.job &&
      (viewModel.detailsLoading ||
        (owner && ownerBids.isLoading) ||
        (contractor && personalBid.isLoading)))
  ) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader
          title='Job Timeline'
          showBack
          onBack={() => navigation.goBack()}
        />
        <LoadingSpinner message='Loading timeline...' />
      </SafeAreaView>
    );
  }

  if (viewModel.jobError || !viewModel.job) {
    return (
      <ErrorView
        message='Failed to load job timeline'
        onRetry={viewModel.refetchJob}
      />
    );
  }

  const approved =
    (
      viewModel.job as typeof viewModel.job & {
        completion_confirmed_by_homeowner?: boolean;
      }
    ).completion_confirmed_by_homeowner === true;
  const released = ['released', 'completed'].includes(
    viewModel.escrowStatus ?? ''
  );
  const currentStepIndex = disputed
    ? 4
    : getJobTimelineStep(
        viewModel.job.status,
        approved,
        viewModel.escrowStatus,
        viewModel.contractStatus
      );

  const milestones = getJobTimelineMilestones(
    viewModel.job.status,
    approved,
    viewModel.escrowStatus,
    viewModel.contractStatus,
    hasBids
  );

  if (disputed) milestones[4] = true; // Active review, never a successful release.
  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader
        title='Job Timeline'
        showBack
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.jobInfo}>
          <Text style={styles.jobTitle}>{viewModel.job.title}</Text>
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>
              {disputed
                ? 'DISPUTE UNDER REVIEW · PAYMENT PAUSED'
                : viewModel.job.status.replace('_', ' ').toUpperCase()}
            </Text>
          </View>
        </View>

        <View style={styles.timeline}>
          {LIFECYCLE_STEPS.map((step, index) => (
            <View key={step.key} style={styles.timelineStep}>
              <View style={styles.stepIndicator}>
                <View
                  style={[
                    styles.stepCircle,
                    {
                      backgroundColor: milestones[index]
                        ? index === currentStepIndex
                          ? me.forest
                          : me.brand
                        : me.bg2,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      milestones[index] && index !== currentStepIndex
                        ? 'checkmark'
                        : step.icon
                    }
                    size={16}
                    color={milestones[index] ? me.onBrand : me.ink3}
                  />
                </View>
                {index < LIFECYCLE_STEPS.length - 1 && (
                  <View
                    style={[
                      styles.stepLine,
                      {
                        backgroundColor:
                          milestones[index] && milestones[index + 1]
                            ? me.brand
                            : me.line,
                      },
                    ]}
                  />
                )}
              </View>
              <View
                style={[
                  styles.stepContent,
                  index === currentStepIndex &&
                    milestones[index] && {
                      backgroundColor: me.brandSoft,
                      borderRadius: 14,
                      padding: 10,
                      marginBottom: 12,
                    },
                ]}
              >
                <Text
                  style={[
                    styles.stepLabel,
                    index === currentStepIndex && styles.currentStepLabel,
                  ]}
                >
                  {disputed && step.key === 'payment'
                    ? 'Payment under review'
                    : step.label}
                </Text>
                <Text style={styles.stepDescription}>
                  {disputed && step.key === 'payment'
                    ? 'Payment disputed · Release paused during review'
                    : disputed && step.key === 'in_progress'
                      ? 'Work status recorded separately from the payment review'
                      : step.key === 'bids' && hasBids
                        ? 'Bid recorded'
                        : step.key === 'bids' &&
                            index > 0 &&
                            currentStepIndex > 1
                          ? 'Bid history unavailable'
                          : step.key === 'payment' &&
                              !milestones[index] &&
                              index < currentStepIndex
                            ? 'Payment history unavailable'
                            : !milestones[index] && index < currentStepIndex
                              ? 'No confirmation recorded'
                              : step.key === 'review' && milestones[index]
                                ? 'Work approved by homeowner'
                                : step.key === 'paid' && !released
                                  ? 'Awaiting escrow release; bank payout follows separately'
                                  : step.description}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg,
  },
  scrollContent: {
    padding: 16,
  },
  jobInfo: {
    backgroundColor: me.forest,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    ...me.shadow.card,
  },
  jobTitle: {
    fontFamily: me.font.display,
    fontSize: 19,
    color: me.surface,
    marginBottom: 12,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    backgroundColor: me.bg2,
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
    color: me.ink2,
    letterSpacing: 0.5,
  },
  timeline: {
    backgroundColor: me.surface,
    padding: 16,
    borderRadius: 18,
  },
  timelineStep: {
    flexDirection: 'row',
    minHeight: 65,
  },
  stepIndicator: {
    alignItems: 'center',
    width: 32,
  },
  stepCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLine: {
    width: 2,
    flex: 1,
    marginVertical: 4,
  },
  stepContent: {
    flex: 1,
    marginLeft: 12,
    paddingBottom: 16,
  },
  stepLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: me.ink,
  },
  currentStepLabel: {
    fontWeight: '700',
    color: me.ink,
  },
  stepDescription: {
    fontSize: 13,
    color: me.ink2,
    marginTop: 2,
  },
});
