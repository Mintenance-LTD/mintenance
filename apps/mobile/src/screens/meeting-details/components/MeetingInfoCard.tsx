import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ContractorMeeting } from '@mintenance/types';
import { me } from '../../../design-system/mint-editorial';
import { styles } from '../../meetingDetailsStyles';
import { formatMeetingTime, getStatusColor } from '../utils';

/**
 * Top info card — meeting type, status badge, scheduled time,
 * participant block, optional notes.
 * Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44g).
 */
export function MeetingInfoCard({
  meeting,
  asContractor = false,
}: {
  meeting: ContractorMeeting;
  asContractor?: boolean;
}) {
  const person = asContractor ? meeting.homeowner : meeting.contractor;
  const name = [person?.first_name, person?.last_name]
    .filter(Boolean)
    .join(' ');
  const label = asContractor ? 'Client' : 'Contractor';
  return (
    <View style={styles.meetingInfo}>
      <View style={styles.meetingHeader}>
        <View style={styles.meetingTitleContainer}>
          <Text style={styles.meetingTitle}>
            {(meeting.meeting_type || 'Meeting')
              .replace('_', ' ')
              .toUpperCase()}
          </Text>
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: getStatusColor(meeting.status) },
            ]}
          >
            <Text style={styles.statusText}>
              {(meeting.status || 'Unconfirmed')
                .replace('_', ' ')
                .toUpperCase()}
            </Text>
          </View>
        </View>
        <Text style={styles.meetingTime}>
          {formatMeetingTime(meeting.scheduled_datetime)}
        </Text>
      </View>

      <View style={styles.participantInfo}>
        <View style={styles.participant}>
          <Ionicons name='person-circle' size={40} color={me.ink2} />
          <View>
            <Text style={styles.participantName}>{name || label}</Text>
            {!!name && <Text style={styles.participantRole}>{label}</Text>}
          </View>
        </View>
      </View>

      {meeting.notes && (
        <View style={styles.notesSection}>
          <Text style={styles.notesTitle}>Notes</Text>
          <Text style={styles.notesText}>{meeting.notes}</Text>
        </View>
      )}
    </View>
  );
}
