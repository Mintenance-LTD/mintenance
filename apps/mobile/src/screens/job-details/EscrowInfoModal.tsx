/**
 * EscrowInfoModal - Explains how escrow protection works.
 *
 * Extracted from JobDetailsScreen to reduce file size.
 */
import React from 'react';
import { View, Text, TouchableOpacity, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../design-system/mint-editorial';
import { styles } from './jobDetailsStyles';

interface EscrowInfoModalProps {
  visible: boolean;
  onClose: () => void;
}

export const EscrowInfoModal: React.FC<EscrowInfoModalProps> = ({
  visible,
  onClose,
}) => (
  <Modal
    visible={visible}
    transparent
    animationType='fade'
    onRequestClose={onClose}
  >
    <View style={styles.modalOverlay}>
      <View
        style={styles.modalContent}
        accessibilityRole='none'
        accessibilityLabel='Protected Payment information'
      >
        <Text style={styles.modalTitle}>How Protected Payment Works</Text>

        <View style={styles.escrowStep}>
          <View
            style={[styles.escrowStepIcon, { backgroundColor: me.brandSoft }]}
          >
            <Ionicons name='shield-checkmark' size={24} color={me.brand} />
          </View>
          <View style={styles.escrowStepContent}>
            <Text style={styles.escrowStepTitle}>Payment through Stripe</Text>
            <Text style={styles.escrowStepDescription}>
              Stripe processes your payment. Mintenance checks the release
              conditions on the job before instructing a transfer.
            </Text>
          </View>
        </View>

        <View style={styles.escrowStep}>
          <View
            style={[styles.escrowStepIcon, { backgroundColor: me.brandSoft }]}
          >
            <Ionicons name='checkmark-circle' size={24} color={me.brand} />
          </View>
          <View style={styles.escrowStepContent}>
            <Text style={styles.escrowStepTitle}>Approve Completed Work</Text>
            <Text style={styles.escrowStepDescription}>
              Review before/after photos and approve the work
            </Text>
          </View>
        </View>

        <View style={styles.escrowStep}>
          <View
            style={[styles.escrowStepIcon, { backgroundColor: me.brandSoft }]}
          >
            <Ionicons name='cash' size={24} color={me.brand} />
          </View>
          <View style={styles.escrowStepContent}>
            <Text style={styles.escrowStepTitle}>Payment Released</Text>
            <Text style={styles.escrowStepDescription}>
              After approval, payment release remains subject to the cooling-off
              period and release checks
            </Text>
          </View>
        </View>

        <Text style={styles.escrowFooterNote}>
          After the 7-day review deadline, automatic approval may apply if all
          checks pass. This does not mean payment has been released.
        </Text>

        <TouchableOpacity
          style={styles.escrowModalButton}
          onPress={onClose}
          accessibilityRole='button'
          accessibilityLabel='Close Protected Payment information'
        >
          <Text style={styles.escrowModalButtonText}>Got it</Text>
        </TouchableOpacity>
      </View>
    </View>
  </Modal>
);
