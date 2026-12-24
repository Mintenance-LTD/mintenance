import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Animated,
  Easing,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { currentLease } from '../services/offline/outboxSession';
import { useNetworkState } from '../hooks/useNetworkState';
import { OfflineManager, SyncStatus } from '../services/OfflineManager';
import { logger } from '../utils/logger';
import { theme } from '../theme';

interface OfflineSyncStatusProps {
  showWhenOnline?: boolean;
  position?: 'top' | 'bottom';
  compact?: boolean;
}

const OfflineSyncStatus: React.FC<OfflineSyncStatusProps> = ({
  position = 'top',
  compact = false,
}) => {
  const { isOnline, connectionQuality } = useNetworkState();
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [pendingCount, setPendingCount] = useState(0);
  const [visible, setVisible] = useState(false);

  const [slideAnim] = useState(
    () => new Animated.Value(position === 'top' ? -100 : 100)
  );
  const [pulseAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    // Subscribe to sync status changes
    const unsubscribe = OfflineManager.onSyncStatusChange((status, count) => {
      setSyncStatus(status);
      setPendingCount(count);
    });

    // Get initial pending count
    OfflineManager.getPendingActionsCount()
      .then(setPendingCount)
      .catch(() => setSyncStatus('error'));

    return unsubscribe;
  }, []);

  useEffect(() => {
    const shouldShow =
      !isOnline ||
      pendingCount > 0 ||
      syncStatus === 'error' ||
      syncStatus === 'syncing';

    if (shouldShow !== visible) {
      setVisible(shouldShow);

      Animated.timing(slideAnim, {
        toValue: shouldShow ? 0 : position === 'top' ? -100 : 100,
        duration: 300,
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver: true,
      }).start();
    }
  }, [isOnline, pendingCount, syncStatus, visible, position, slideAnim]);

  useEffect(() => {
    // Pulse animation for syncing status
    if (syncStatus === 'syncing') {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 0.7,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 800,
            useNativeDriver: true,
          }),
        ])
      );
      pulse.start();
      return () => pulse.stop();
    } else {
      pulseAnim.setValue(1);
    }
  }, [syncStatus, pulseAnim]);

  const handleSyncNow = async () => {
    try {
      await OfflineManager.syncQueue();
      logger.userAction('manual_sync_triggered');
    } catch (error) {
      Alert.alert(
        'Sync Failed',
        'Unable to sync pending changes. Please check your connection and try again.',
        [{ text: 'OK' }]
      );
      logger.error('Manual sync failed:', error);
    }
  };

  const review = async () => {
    const lease = currentLease();
    try {
      const queue = await OfflineManager.getQueue();
      if (lease !== currentLease()) return;
      const item = queue.find((action) => action.review) ?? queue[0];
      if (!item) return handleSyncNow();
      const data = item.data as Record<string, unknown>;
      const label = String(
        data.messageText ||
          data.message ||
          data.title ||
          data.messageType ||
          item.entity
      ).slice(0, 80);
      const act = async (retry: boolean) => {
        if (lease !== currentLease()) return;
        try {
          if (retry) await OfflineManager.syncQueue(item.id);
          else await OfflineManager.discard(item.id);
        } catch {
          Alert.alert('Unable to update pending changes', 'Please try again.');
        }
      };
      Alert.alert(
        'Pending ' + item.entity,
        label +
          (item.review
            ? '\n\nDelivery is unconfirmed. Check the server copy first. Another attempt could create a duplicate.'
            : '\n\nSaved on this device. Will send when you reconnect.'),
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => void act(false),
          },
          ...(isOnline
            ? [{ text: 'Retry', onPress: () => void act(true) }]
            : []),
        ]
      );
    } catch {
      Alert.alert(
        'Unable to read pending changes',
        'Try opening the app again.'
      );
    }
  };

  const handleClearQueue = () => {
    const lease = currentLease();
    Alert.alert(
      'Clear Pending Changes',
      `Are you sure you want to discard ${pendingCount} pending changes? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            if (lease !== currentLease()) return;
            try {
              for (const row of await OfflineManager.getQueue()) {
                if (lease !== currentLease()) return;
                await OfflineManager.discard(row.id);
              }
            } catch {
              Alert.alert('Could not clear pending changes');
              return;
            }
            logger.userAction('offline_queue_cleared', { count: pendingCount });
          },
        },
      ]
    );
  };

  const getStatusConfig = () => {
    if (!isOnline) {
      return {
        icon: 'cloud-offline-outline' as const,
        color: theme.colors.accent,
        text: 'Offline',
        description:
          pendingCount > 0
            ? `${pendingCount} changes pending`
            : 'Working offline',
        backgroundColor: theme.colors.accentLight,
      };
    }

    switch (syncStatus) {
      case 'syncing':
        return {
          icon: 'sync-outline' as const,
          color: theme.colors.textPrimary,
          text: 'Syncing',
          description: 'Syncing pending changes...',
          backgroundColor: 'rgba(34, 34, 34, 0.04)',
        };
      case 'error':
        return {
          icon: 'alert-circle-outline' as const,
          color: theme.colors.error,
          text: 'Sync Error',
          description: `${pendingCount} changes failed to sync`,
          backgroundColor: '#FEF2F2',
        };
      case 'pending':
        return {
          icon: 'time-outline' as const,
          color: theme.colors.accent,
          text: 'Pending',
          description: `${pendingCount} changes waiting to sync`,
          backgroundColor: theme.colors.accentLight,
        };
      default:
        return {
          icon: 'checkmark-circle-outline' as const,
          color: theme.colors.primary,
          text: 'Synced',
          description: 'All changes synced',
          backgroundColor: '#ECFDF5',
        };
    }
  };

  const statusConfig = getStatusConfig();

  if (compact) {
    return (
      <Animated.View
        style={[
          styles.compactContainer,
          { transform: [{ translateY: slideAnim }] },
          { backgroundColor: statusConfig.backgroundColor },
        ]}
      >
        <TouchableOpacity
          style={styles.compactContent}
          accessibilityRole='button'
          onPress={review}
          disabled={
            syncStatus === 'syncing' ||
            (pendingCount === 0 && syncStatus !== 'error')
          }
        >
          <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
            <Ionicons
              name={statusConfig.icon}
              size={16}
              color={statusConfig.color}
            />
          </Animated.View>
          <Text style={[styles.compactText, { color: statusConfig.color }]}>
            {statusConfig.text}
            {pendingCount > 0 && syncStatus !== 'syncing'
              ? ' · Review (' + pendingCount + ')'
              : ''}
          </Text>
        </TouchableOpacity>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      style={[
        styles.container,
        position === 'top' ? styles.topPosition : styles.bottomPosition,
        { transform: [{ translateY: slideAnim }] },
        { backgroundColor: statusConfig.backgroundColor },
      ]}
    >
      <View style={styles.content}>
        <View style={styles.leftContent}>
          <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
            <Ionicons
              name={statusConfig.icon}
              size={24}
              color={statusConfig.color}
            />
          </Animated.View>
          <View style={styles.textContent}>
            <Text style={[styles.statusText, { color: statusConfig.color }]}>
              {statusConfig.text}
            </Text>
            <Text style={styles.descriptionText}>
              {statusConfig.description}
            </Text>
            {connectionQuality === 'poor' && (
              <Text style={styles.connectionText}>
                Slow connection detected
              </Text>
            )}
          </View>
        </View>

        <View style={styles.rightContent}>
          {pendingCount > 0 && isOnline && syncStatus !== 'syncing' && (
            <TouchableOpacity
              style={[styles.actionButton, { borderColor: statusConfig.color }]}
              onPress={review}
              accessibilityRole='button'
              accessibilityLabel={`Review, ${pendingCount} changes pending`}
              accessibilityHint='Double tap to review pending changes'
            >
              <Text
                style={[styles.actionButtonText, { color: statusConfig.color }]}
              >
                Review
              </Text>
            </TouchableOpacity>
          )}

          {pendingCount > 0 && (
            <TouchableOpacity
              style={styles.clearButton}
              onPress={handleClearQueue}
              accessibilityRole='button'
              accessibilityLabel={`Clear ${pendingCount} pending changes`}
              accessibilityHint='Double tap to discard all pending offline changes'
            >
              <Ionicons
                name='trash-outline'
                size={16}
                color={theme.colors.textTertiary}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
    zIndex: 1000,
  },
  topPosition: {
    top: 0,
    paddingTop: 48,
  },
  bottomPosition: {
    bottom: 0,
    paddingBottom: 32,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  leftContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  textContent: {
    marginLeft: 12,
    flex: 1,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
  },
  descriptionText: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 4,
  },
  connectionText: {
    fontSize: 12,
    color: theme.colors.accent,
    fontStyle: 'italic',
  },
  rightContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  actionButtonText: {
    fontSize: 12,
    fontWeight: '500',
  },
  clearButton: {
    padding: 8,
    borderRadius: 12,
  },
  compactContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    paddingVertical: 8,
    paddingTop: 48,
    zIndex: 1000,
  },
  compactContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  compactText: {
    fontSize: 12,
    fontWeight: '500',
  },
});

export default OfflineSyncStatus;
