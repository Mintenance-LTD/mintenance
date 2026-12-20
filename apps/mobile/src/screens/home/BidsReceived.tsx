/**
 * BidsReceived Component
 *
 * Clean Airbnb-style bid cards with avatar, contractor info,
 * bold bid amount, and subtle review button.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Skeleton } from '../../components/skeletons/Skeleton';
import { me } from '../../design-system/mint-editorial';
import { formatCurrency } from '../../utils/formatCurrency';

const AVATAR_COLORS = [
  '#EF4444',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#06B6D4',
  '#EC4899',
  '#6B7280',
];

const getAvatarColor = (name: string): string => {
  const charCode = name.charCodeAt(0) || 0;
  return AVATAR_COLORS[charCode % AVATAR_COLORS.length] ?? '#6B7280';
};

const getInitial = (name: string): string =>
  (name.charAt(0) || '?').toUpperCase();

interface Bid {
  id: string;
  contractorName: string;
  jobTitle: string;
  amount: number;
  status: string;
  jobId?: string;
}

const getBidLabel = (
  bid: Bid,
  allBids: Bid[]
): { text: string; color: string; bg: string } | null => {
  const comparable = allBids.filter(
    (item) =>
      !!bid.jobId && item.jobId === bid.jobId && Number.isFinite(item.amount)
  );
  if (comparable.length < 2) return null;
  if (
    comparable.every(
      (other) => other.id === bid.id || bid.amount < other.amount
    )
  )
    return {
      text: 'Lowest shown',
      color: me.brand,
      bg: me.brandSoft,
    };
  return null;
};

interface BidsReceivedProps {
  isLoading?: boolean;
  bids: Bid[];
  onReviewPress?: (bidId: string) => void;
  onViewAllPress?: () => void;
}

export const BidsReceived: React.FC<BidsReceivedProps> = ({
  isLoading,
  bids,
  onReviewPress,
  onViewAllPress,
}) => {
  if (isLoading) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Bids Received</Text>
        </View>
        {[1, 2, 3].map((key) => (
          <View key={key} style={styles.bidCard}>
            <Skeleton width={44} height={44} borderRadius={22} />
            <View style={styles.bidInfo}>
              <Skeleton width={120} height={14} borderRadius={4} />
              <Skeleton
                width={90}
                height={12}
                borderRadius={4}
                style={{ marginTop: 4 }}
              />
            </View>
            <View style={styles.bidRight}>
              <Skeleton width={60} height={22} borderRadius={4} />
            </View>
          </View>
        ))}
      </View>
    );
  }

  if (bids.length === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.emptyCard}>
          <View style={styles.emptyCardLeft}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name='mail-outline' size={24} color={me.brand} />
            </View>
            <View style={styles.emptyCardText}>
              <Text style={styles.emptyCardTitle}>Bids Received</Text>
              <Text style={styles.emptyCardSubtitle}>No new bids yet</Text>
            </View>
          </View>
          {onViewAllPress && (
            <TouchableOpacity
              style={styles.emptyCardButton}
              onPress={onViewAllPress}
              accessibilityRole='button'
              accessibilityLabel='View your posted jobs'
            >
              <Text style={styles.emptyCardButtonText}>View jobs</Text>
              <Ionicons name='arrow-forward' size={14} color={me.brand} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  const visibleBids = bids.slice(0, 3);
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Bids Received</Text>
        {onViewAllPress && (
          <TouchableOpacity
            onPress={onViewAllPress}
            accessibilityRole='button'
            accessibilityLabel='View your posted jobs'
            style={styles.jobsLink}
          >
            <Text style={styles.viewAll}>View jobs</Text>
          </TouchableOpacity>
        )}
      </View>

      {visibleBids.map((bid) => {
        const label = getBidLabel(bid, visibleBids);
        const amount = formatCurrency(bid.amount);
        const actionable = !!(bid.jobId && onReviewPress);
        return (
          <TouchableOpacity
            key={bid.id}
            style={styles.bidCard}
            disabled={!actionable}
            accessible
            accessibilityRole={actionable ? 'button' : 'text'}
            accessibilityLabel={`${actionable ? 'Review bid from ' : ''}${bid.contractorName}, ${amount}, ${bid.jobTitle}`}
            onPress={() => onReviewPress?.(bid.id)}
          >
            <View
              style={[
                styles.bidAvatar,
                { backgroundColor: getAvatarColor(bid.contractorName) },
              ]}
            >
              <Text style={styles.avatarInitial}>
                {getInitial(bid.contractorName)}
              </Text>
            </View>
            <View style={styles.bidInfo}>
              <View style={styles.nameRow}>
                <Text style={styles.contractorName} numberOfLines={2}>
                  {bid.contractorName}
                </Text>
                {label && (
                  <View
                    style={[styles.bidLabel, { backgroundColor: label.bg }]}
                  >
                    <Text style={[styles.bidLabelText, { color: label.color }]}>
                      {label.text}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.jobTitle} numberOfLines={2}>
                {bid.jobTitle}
              </Text>
            </View>
            <View style={styles.bidRight}>
              <Text style={styles.bidAmount}>{amount}</Text>
              {actionable && (
                <View style={styles.reviewButton}>
                  <Text style={styles.reviewText}>Review</Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    flexWrap: 'wrap',
  },
  title: {
    fontFamily: me.font.display,
    fontSize: 22,
    color: me.ink,
    letterSpacing: me.displayTracking,
  },
  jobsLink: { minHeight: 44, justifyContent: 'center' },
  viewAll: {
    color: me.brand2,
    fontWeight: '600',
    fontSize: 14,
  },
  bidCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: me.surface,
    borderRadius: me.radius.card,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: me.line,
    ...me.shadow.card,
  },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: me.surface,
    borderWidth: 1,
    borderColor: me.line2,
    borderRadius: me.radius.card,
    gap: 8,
  },
  emptyCardLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: me.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCardText: {
    flex: 1,
  },
  emptyCardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: me.ink,
    marginBottom: 2,
  },
  emptyCardSubtitle: {
    fontSize: 14,
    color: me.ink2,
  },
  emptyCardButton: {
    maxWidth: '36%',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  emptyCardButtonText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: me.brand,
  },
  bidAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarInitial: {
    fontSize: 16,
    fontWeight: '700',
    color: me.onBrand,
  },
  bidInfo: {
    flex: 1,
  },
  nameRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  bidLabel: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  bidLabelText: {
    fontSize: 10,
    fontWeight: '700',
  },
  contractorName: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '600',
    color: me.ink,
  },
  jobTitle: {
    fontSize: 13,
    color: me.ink2,
  },
  bidRight: {
    alignItems: 'flex-end',
    marginLeft: 12,
  },
  bidAmount: {
    fontFamily: me.font.display,
    fontSize: 22,
    color: me.ink,
    marginBottom: 4,
    letterSpacing: me.displayTracking,
  },
  reviewButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: me.brand,
    borderRadius: me.radius.btn,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  reviewText: {
    color: me.onBrand,
    fontSize: 12,
    fontWeight: '600',
  },
});
