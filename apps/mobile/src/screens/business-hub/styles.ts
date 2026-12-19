/**
 * BusinessHubScreen — styles split out to stay under the 300-line
 * per-file MDC cap. All values come from `me.*` tokens.
 */
import { StyleSheet } from 'react-native';
import { me } from '../../design-system/mint-editorial';

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: me.brand,
    textTransform: 'uppercase',
    letterSpacing: 1.6,
    marginBottom: 8,
  },
  headline: {
    fontFamily: me.font.display,
    fontSize: 32,
    color: me.ink,
    letterSpacing: me.displayTracking,
    marginBottom: 8,
  },
  quick: {
    backgroundColor: me.forest,
    marginHorizontal: 16,
    paddingHorizontal: 6,
    paddingVertical: 18,
    borderRadius: 22,
    flexDirection: 'row',
    ...me.shadow.card,
  },
  shortcut: { alignItems: 'center', flex: 1, gap: 10 },
  shortcutLabel: {
    fontSize: 13,
    color: me.surface,
    fontWeight: '700',
    textAlign: 'center',
  },
  section: {
    fontFamily: me.font.display,
    fontSize: 18,
    color: me.ink,
    marginLeft: 20,
    marginTop: 24,
    marginBottom: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 10,
  },
  toolCard: {
    width: '48%',
    flexGrow: 1,
    minHeight: 68,
    padding: 11,
    gap: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: me.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: me.line2,
    ...me.shadow.card,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolLabel: { fontWeight: '700', fontSize: 14, color: me.ink, flexShrink: 1 },
});
