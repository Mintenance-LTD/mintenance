import { StyleSheet, Platform } from 'react-native';
import { me } from '../../design-system/mint-editorial';

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: me.line2,
    backgroundColor: me.surface,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: me.bg2,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '600',
    color: me.ink,
  },
  placeholder: {
    width: 44,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  section: {
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: me.ink,
    marginBottom: 12,
  },
  participantCard: {
    backgroundColor: me.surface,
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  participantAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: me.bg2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  participantName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: me.ink,
  },
  hostBadge: {
    backgroundColor: me.brand,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  hostBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: me.onBrand,
  },
  callTypeContainer: {
    gap: 8,
  },
  callTypeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: me.surface,
    padding: 16,
    borderRadius: 12,
    gap: 12,
  },
  callTypeOptionSelected: {
    backgroundColor: me.brand,
  },
  callTypeLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: me.ink,
  },
  callTypeLabelSelected: {
    color: me.onBrand,
  },
  quickOptionsContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickOption: {
    flexGrow: 1,
    flexBasis: '46%',
    backgroundColor: me.surface,
    padding: 16,
    borderRadius: 12,
  },
  quickOptionSelected: {
    backgroundColor: me.brandSoft,
    borderWidth: 2,
    borderColor: me.brand,
  },
  quickOptionLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: me.ink,
    marginBottom: 4,
  },
  quickOptionLabelSelected: {
    color: me.ink,
  },
  quickOptionTime: {
    fontSize: 14,
    color: me.ink2,
  },
  quickOptionTimeSelected: {
    color: me.ink,
  },
  customTimeContainer: {
    gap: 8,
  },
  dateTimeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: me.surface,
    padding: 16,
    borderRadius: 12,
    gap: 12,
  },
  dateTimeButtonText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: me.ink,
  },
  summaryContainer: {
    marginTop: 24,
    marginBottom: 24,
  },
  summaryCard: {
    backgroundColor: me.surface,
    padding: 20,
    borderRadius: 16,
    ...me.shadow.card,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  summaryTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: me.ink,
  },
  summaryDateTime: {
    fontSize: 18,
    fontWeight: '700',
    color: me.ink,
    marginBottom: 4,
  },
  summaryType: {
    fontSize: 14,
    color: me.ink2,
  },
  bottomActions: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 16,
    paddingBottom: Platform.OS === 'ios' ? 34 : 16,
    backgroundColor: me.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: me.line2,
    gap: 12,
  },
  actionButton: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: me.bg2,
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: me.ink,
  },
  scheduleButton: {
    backgroundColor: me.brand,
  },
  scheduleButtonDisabled: { backgroundColor: me.ink3 },
  scheduleButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: me.onBrand,
  },
});
