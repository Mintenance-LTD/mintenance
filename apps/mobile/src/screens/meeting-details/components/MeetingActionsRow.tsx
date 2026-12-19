import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../../design-system/mint-editorial';
import { styles } from '../../meetingDetailsStyles';

/**
 * Four-button action row: Call / Message / Reschedule / Cancel.
 * Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44g).
 */
export function MeetingActionsRow({
  canCall = true,
  canMessage = true,
  canChange = true,
  onCall,
  onMessage,
  onReschedule,
  onCancel,
}: {
  canCall?: boolean;
  canMessage?: boolean;
  canChange?: boolean;
  onCall: () => void;
  onMessage: () => void;
  onReschedule: () => void;
  onCancel: () => void;
}) {
  if (!canCall && !canMessage && !canChange) return null;
  return (
    <View style={styles.actionsSection}>
      <Text style={styles.sectionTitle}>Actions</Text>
      <View style={styles.actionButtons}>
        {canCall && (
          <TouchableOpacity
            accessibilityRole='button'
            style={styles.actionButton}
            onPress={onCall}
          >
            <Ionicons name='call' size={20} color={me.brand} />
            <Text style={styles.actionButtonText}>Call</Text>
          </TouchableOpacity>
        )}

        {canMessage && (
          <TouchableOpacity
            accessibilityRole='button'
            style={styles.actionButton}
            onPress={onMessage}
          >
            <Ionicons name='chatbubble' size={20} color={me.ink2} />
            <Text style={styles.actionButtonText}>Message</Text>
          </TouchableOpacity>
        )}

        {canChange && (
          <TouchableOpacity
            accessibilityRole='button'
            style={styles.actionButton}
            onPress={onReschedule}
          >
            <Ionicons name='calendar' size={20} color={me.ink2} />
            <Text style={styles.actionButtonText}>Reschedule</Text>
          </TouchableOpacity>
        )}

        {canChange && (
          <TouchableOpacity
            accessibilityRole='button'
            style={styles.actionButton}
            onPress={onCancel}
          >
            <Ionicons name='close-circle' size={20} color={me.errFg} />
            <Text style={styles.actionButtonText}>Cancel</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}
