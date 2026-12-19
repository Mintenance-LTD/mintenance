import { StyleSheet } from 'react-native';
import { me } from '../../../design-system/mint-editorial';

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 40,
  },

  // Stat Cards — overlap hero bottom
  statCardsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    // Positive gap so these shadowed cards sit clearly BELOW the hero's
    // "This month / In escrow" row instead of overlapping it (was -20, which
    // pulled them up into the hero card and clashed). marginBottom keeps the
    // separation to the Budget Overview card below.
    marginTop: 8,
    marginBottom: 16,
  },
  statCard: {
    flex: 1,
    backgroundColor: me.surface,
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    ...me.shadow.card,
  },
  statCardValue: {
    fontSize: 15,
    fontWeight: '700',
    color: me.ink,
    letterSpacing: -0.3,
    marginTop: 6,
  },
  statCardLabel: {
    fontSize: 11,
    color: me.ink2,
    fontWeight: '500',
    marginTop: 2,
  },

  // Content body
  contentBody: {
    paddingTop: 16,
    paddingHorizontal: 16,
  },

  // Section Card
  sectionCard: {
    backgroundColor: me.surface,
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    ...me.shadow.card,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: me.ink,
    letterSpacing: -0.3,
  },
  viewAllText: {
    fontSize: 14,
    color: me.ink,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },

  // Budget Overview
  budgetHint: { fontSize: 14, lineHeight: 21, color: me.ink2 },

  // Category Progress Bars
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  categoryIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  categoryInfo: {
    flex: 1,
  },
  categoryTopRow: {
    gap: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  categoryName: {
    flexShrink: 1,
    fontSize: 14,
    color: me.ink,
    fontWeight: '600',
  },
  categoryAmount: {
    fontSize: 14,
    color: me.ink,
    fontWeight: '700',
  },
  progressBarBg: {
    height: 6,
    backgroundColor: me.bg3,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: 6,
    borderRadius: 3,
  },

  // Subscription
  subscriptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: me.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    ...me.shadow.card,
  },
  subscriptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  subscriptionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subscriptionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: me.ink,
    textTransform: 'capitalize',
  },
  subscriptionStatus: {
    fontSize: 12,
    color: me.brand,
    fontWeight: '500',
    marginTop: 2,
    textTransform: 'capitalize',
  },

  // Transactions
  transactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: me.line2,
  },
  transactionRowLast: {
    borderBottomWidth: 0,
  },
  transactionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  transactionInfo: {
    flex: 1,
    marginRight: 12,
  },
  transactionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: me.ink,
  },
  transactionDate: {
    fontSize: 12,
    color: me.ink3,
    marginTop: 2,
  },
  transactionRight: {
    alignItems: 'flex-end',
  },
  transactionAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: me.ink,
  },
  transactionStatusWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  transactionStatus: {
    fontSize: 11,
    fontWeight: '500',
    textTransform: 'capitalize',
  },

  // Empty
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: me.bg2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: me.ink,
    marginBottom: 4,
  },
  emptyText: {
    fontSize: 14,
    color: me.ink3,
    textAlign: 'center',
  },
  emptySubtext: {
    fontSize: 13,
    color: me.ink3,
    textAlign: 'center',
  },

  bottomSpacer: {
    height: 20,
  },
});
