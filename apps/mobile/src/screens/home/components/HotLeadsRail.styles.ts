import { StyleSheet } from 'react-native';
import { me } from '../../../design-system/mint-editorial';

export const styles = StyleSheet.create({
  section: { marginBottom: 14 },
  headerRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  eyebrow: {
    fontSize: 12,
    color: me.ink2,
    textTransform: 'uppercase',
    letterSpacing: 0.9,
    fontWeight: '700',
  },
  seeAll: { fontSize: 12, color: me.brand2, fontWeight: '600' },

  row: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    marginBottom: 8,
    backgroundColor: me.surface,
    borderWidth: 1,
    borderColor: me.line,
    borderRadius: 14,
    alignItems: 'center',
  },
  rowHot: { borderColor: me.brand },
  leftRail: {
    width: 4,
    height: 36,
    borderRadius: 9999,
    backgroundColor: me.bg3,
  },
  leftRailHot: { backgroundColor: me.brand },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 14, fontWeight: '600', color: me.ink },
  rowSubtitle: { fontSize: 12, color: me.ink2 },

  pill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9999,
    minWidth: 38,
    alignItems: 'center',
  },
  pillHot: { backgroundColor: me.brandSoft },
  pillCool: { backgroundColor: me.bg3 },
  pillText: { fontSize: 12, fontWeight: '700' },
  pillTextHot: { color: me.brand2 },
  pillTextCool: { color: me.ink2 },
});
