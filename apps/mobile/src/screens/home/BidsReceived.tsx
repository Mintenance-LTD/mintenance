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
          <Text style={styles.title}>Bids received</Text>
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
              <Text style={styles.emptyCardTitle}>Bids received</Text>
              <Text style={styles.emptyCardSubtitle}>
                No bids yet for your open requests
              </Text>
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

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Bids received</Text>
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

      {bids.slice(0, 3).map((bid) => {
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
            <View style={styles.bidAvatar}>
              <Text style={styles.avatarInitial}>
                {getInitial(bid.contractorName)}
              </Text>
            </View>
            <View style={styles.bidInfo}>
              <Text style={styles.contractorName} numberOfLines={2}>
                {bid.contractorName}
              </Text>
              <Text style={styles.jobTitle} numberOfLines={2}>
                {bid.jobTitle}
              </Text>
              <View style={styles.priceRow}>
                <Text style={styles.bidAmount}>{amount}</Text>
                {actionable && (
                  <View style={styles.reviewButton}>
                    <Text style={styles.reviewText}>Review</Text>
                    <Ionicons
                      name='chevron-forward'
                      size={16}
                      color={me.brand2}
                      accessible={false}
                    />
                  </View>
                )}
              </View>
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
    alignItems: 'flex-start',
    backgroundColor: me.surface,
    borderRadius: me.radius.card,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: me.line,
    ...me.shadow.card,
  },
  emptyCard: {
    backgroundColor: me.surface,
    borderRadius: me.radius.card,
    padding: 20,
    borderWidth: 1,
    borderColor: me.line,
    ...me.shadow.card,
  },
  emptyCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 16,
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
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 6,
    backgroundColor: me.bg2,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  emptyCardButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: me.brand,
  },
  bidAvatar: {
    backgroundColor: me.brandSoft,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarInitial: { fontSize: 16, fontWeight: '700', color: me.brand2 },
  bidInfo: { flex: 1, gap: 3 },
  contractorName: {
    fontSize: 15,
    fontWeight: '600',
    color: me.ink,
  },
  jobTitle: {
    fontSize: 13,
    color: me.ink2,
  },
  bidRight: { alignItems: 'flex-end', marginLeft: 12 },
  priceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  bidAmount: {
    fontFamily: me.font.display,
    fontSize: 19,
    color: me.ink,
    letterSpacing: me.displayTracking,
  },
  reviewButton: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  reviewText: { fontSize: 14, fontWeight: '600', color: me.brand2 },
});
