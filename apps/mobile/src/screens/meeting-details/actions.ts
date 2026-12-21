import { Alert, Linking } from 'react-native';
import type { ContractorMeeting } from '@mintenance/types';

import { MeetingService } from '../../services/MeetingService';

/**
 * Side-effect handlers for the "Actions" row on the
 * MeetingDetailsScreen. Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44g).
 */

interface NavigationLike {
  getParent?: () =>
    { popTo?: (name: string, params: object) => void } | undefined;
  goBack: () => void;
  navigate: (screen: string, params?: Record<string, unknown>) => void;
}

export function callParticipant(
  meeting: ContractorMeeting | null,
  asContractor: boolean
): void {
  const participant = asContractor ? meeting?.homeowner : meeting?.contractor;
  if (participant?.phone) {
    void Linking.openURL('tel:' + participant.phone).catch(() =>
      Alert.alert('Unable to open the phone app')
    );
  } else {
    Alert.alert(
      'No Phone Number',
      'No phone number is available for this meeting.'
    );
  }
}

export function messageParticipant(
  meeting: ContractorMeeting | null,
  navigation: NavigationLike,
  asContractor: boolean
): void {
  if (!meeting?.job_id) return;
  const target = {
    screen: 'MessagingTab',
    params: {
      screen: 'Messaging',
      params: {
        conversationId: meeting.job_id,
        recipientId: asContractor
          ? meeting.homeowner_id
          : meeting.contractor_id,
        jobTitle: meeting.job?.title,
      },
    },
  };
  const root = navigation.getParent?.();
  if (root?.popTo) root.popTo('Main', target);
  else navigation.navigate('Main', target);
}

export function rescheduleMeeting(
  meeting: ContractorMeeting | null,
  meetingId: string,
  navigation: NavigationLike
): void {
  Alert.alert(
    'Reschedule Meeting',
    'Would you like to reschedule this meeting?',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reschedule',
        onPress: () =>
          navigation.navigate('MeetingSchedule', {
            contractorId: meeting?.contractor_id,
            jobId: meeting?.job_id,
            rescheduleMeetingId: meetingId,
          }),
      },
    ]
  );
}

export function cancelMeeting(args: {
  meetingId: string;
  userId: string;
  onCancelled: () => void;
}): void {
  const { meetingId, userId, onCancelled } = args;
  Alert.alert(
    'Cancel Meeting',
    'Are you sure you want to cancel this meeting?',
    [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, Cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            await MeetingService.updateMeetingStatus(
              meetingId,
              'cancelled',
              userId,
              'Cancelled by homeowner'
            );
            Alert.alert('Meeting Cancelled', 'The meeting has been cancelled.');
            onCancelled();
          } catch {
            Alert.alert('Error', 'Failed to cancel meeting');
          }
        },
      },
    ]
  );
}
