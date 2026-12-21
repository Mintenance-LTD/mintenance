import { StyleSheet } from 'react-native';
import { me } from '../../design-system/mint-editorial';
import type { Ionicons } from '@expo/vector-icons';
// Category marker config — icon + color per trade.
// 2026-05-27 audit-72 P2: extended to cover every entry in
// packages/api-contracts JOB_CATEGORIES. Live DB had a `handyman` job
// (verified via Supabase MCP) that fell back to the generic grey
// hammer marker because it wasn't represented here. The categories
// below must stay in sync with JOB_CATEGORIES; the CATEGORIES array
// below covers the same set for the pill filter row.
export const CATEGORY_MARKERS: Record<
  string,
  { icon: keyof typeof Ionicons.glyphMap; bg: string }
> = {
  plumbing: { icon: 'water', bg: me.brand },
  electrical: { icon: 'flash', bg: me.accent },
  roofing: { icon: 'home', bg: me.brand },
  painting: { icon: 'color-palette', bg: '#3B82F6' },
  carpentry: { icon: 'hammer', bg: me.accent },
  cleaning: { icon: 'sparkles', bg: '#3B82F6' },
  hvac: { icon: 'thermometer', bg: me.errFg },
  landscaping: { icon: 'leaf', bg: me.brand },
  appliance: { icon: 'settings', bg: me.accent },
  general: { icon: 'construct', bg: me.ink2 },
  // audit-72 P2 additions
  handyman: { icon: 'build', bg: me.accent },
  flooring: { icon: 'grid', bg: me.brand },
  tiling: { icon: 'apps', bg: me.brand },
  plastering: { icon: 'brush', bg: me.accent },
  guttering: { icon: 'rainy', bg: me.brand },
  fencing: { icon: 'shield', bg: me.accent },
  damp: { icon: 'water-outline', bg: me.errFg },
  pest_control: { icon: 'bug', bg: me.errFg },
  heating: { icon: 'flame', bg: me.errFg },
  gardening: { icon: 'flower', bg: me.brand },
  other: { icon: 'ellipsis-horizontal', bg: me.ink2 },
};

// Category tabs
export const CATEGORIES = [
  {
    id: null,
    name: 'All',
    icon: 'grid-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'plumbing',
    name: 'Plumbing',
    icon: 'water-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'electrical',
    name: 'Electrical',
    icon: 'flash-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'appliance',
    name: 'Appliances',
    icon: 'home-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'hvac',
    name: 'HVAC',
    icon: 'snow-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'roofing',
    name: 'Roofing',
    icon: 'home-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'painting',
    name: 'Painting',
    icon: 'color-palette-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'carpentry',
    name: 'Carpentry',
    icon: 'hammer-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'cleaning',
    name: 'Cleaning',
    icon: 'sparkles-outline' as keyof typeof Ionicons.glyphMap,
  },
  // 2026-05-26 audit-49 P2: live DB has posted landscaping jobs +
  // CATEGORY_MARKERS above already knows the icon/colour, but the
  // pill was missing so landscaping jobs only showed under "All".
  // packages/api-contracts also includes landscaping as a valid
  // category — adding it here closes the filter gap.
  {
    id: 'landscaping',
    name: 'Landscaping',
    icon: 'leaf-outline' as keyof typeof Ionicons.glyphMap,
  },
  // 2026-05-27 audit-72 P2: extend pill filters to match the full
  // shared JOB_CATEGORIES list. Without these the contractor can see
  // a handyman job under "All" but can't intentionally filter for it
  // — and live DB confirmed a handyman job exists. Adding the
  // remainder so the discover-filter contract matches the post-job
  // category contract.
  {
    id: 'handyman',
    name: 'Handyman',
    icon: 'build-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'heating',
    name: 'Heating',
    icon: 'flame-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'gardening',
    name: 'Gardening',
    icon: 'flower-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'flooring',
    name: 'Flooring',
    icon: 'grid-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'tiling',
    name: 'Tiling',
    icon: 'apps-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'plastering',
    name: 'Plastering',
    icon: 'brush-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'guttering',
    name: 'Guttering',
    icon: 'rainy-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'fencing',
    name: 'Fencing',
    icon: 'shield-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'damp',
    name: 'Damp',
    icon: 'water-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'pest_control',
    name: 'Pest control',
    icon: 'bug-outline' as keyof typeof Ionicons.glyphMap,
  },
  // 2026-05-27 audit-82 P3: `general` is a canonical category in
  // packages/api-contracts JOB_CATEGORIES and CATEGORY_MARKERS above
  // already knows its icon/colour, but the pill was missing so a
  // contractor could see "general" jobs under "All" but couldn't
  // intentionally filter for them. Live shows 0 today; this closes
  // the filter / enum drift before the first one posts.
  {
    id: 'general',
    name: 'General',
    icon: 'construct-outline' as keyof typeof Ionicons.glyphMap,
  },
  {
    id: 'other',
    name: 'Other',
    icon: 'ellipsis-horizontal-outline' as keyof typeof Ionicons.glyphMap,
  },
];

// Keep road hierarchy and park/water landmarks visible without competing POIs.
export const daylightMap = [
  { elementType: 'geometry', stylers: [{ color: '#eef1ed' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#536663' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ visibility: 'on' }, { color: '#cce7d3' }],
  },
  {
    featureType: 'landscape.natural',
    elementType: 'geometry',
    stylers: [{ color: '#dfeddd' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#b6dce8' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.fill',
    stylers: [{ color: '#ffffff' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#dce2de' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.fill',
    stylers: [{ color: '#ffe4ad' }],
  },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];
export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: me.bg },
  map: { flex: 1, backgroundColor: me.bg2, overflow: 'hidden' },
  mapCover: {
    backgroundColor: me.bg2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 58,
    gap: 10,
  },
  mapSymbol: {
    height: 54,
    width: 54,
    borderRadius: 18,
    backgroundColor: me.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 18,
    paddingRight: 6,
    backgroundColor: me.brandSoft,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  grip: {
    position: 'absolute',
    top: 5,
    width: 36,
    height: 4,
    left: '50%',
    marginLeft: -18,
    borderRadius: 4,
    backgroundColor: me.line,
  },
  header: { position: 'absolute', top: 0, left: 0, right: 0 },
  search: {
    backgroundColor: me.surface,
    borderRadius: 18,
    marginHorizontal: 14,
    ...me.shadow.pop,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    paddingHorizontal: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: me.ink,
    paddingHorizontal: 6,
    minHeight: 48,
  },
  icon: {
    height: 44,
    width: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { paddingHorizontal: 14, gap: 7, paddingTop: 10, paddingBottom: 12 },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    borderRadius: 24,
    backgroundColor: me.surface,
    ...me.shadow.card,
  },
  dark: { backgroundColor: me.forest },
  light: { color: me.surface },
  text: { fontSize: 14, color: me.ink, fontWeight: '700', flexShrink: 1 },
  caption: { fontSize: 12, lineHeight: 18, color: me.ink2, fontWeight: '500' },
  identity: { alignItems: 'center', paddingTop: 5 },
  base: {
    height: 24,
    width: 24,
    borderWidth: 3,
    borderColor: me.surface,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: me.infoFg,
  },
  roundPin: {
    borderRadius: 24,
    backgroundColor: me.surface,
    borderColor: me.forest,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundPicked: {
    backgroundColor: me.forest,
    borderColor: me.mint,
    borderWidth: 2.5,
  },
  pinUrgency: {
    position: 'absolute',
    top: 1,
    right: 2,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: me.surface,
    backgroundColor: '#ef6949',
  },
  pinWrap: {
    minHeight: 48,
    minWidth: 52,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 3,
    paddingTop: 4,
  },
  pin: {
    paddingHorizontal: 10,
    minHeight: 36,
    borderRadius: 24,
    borderColor: me.forest,
    borderWidth: 1.5,
    backgroundColor: me.surface,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activePin: {
    backgroundColor: me.forest,
    borderColor: me.surface,
    borderWidth: 2.5,
    ...me.shadow.card,
    minHeight: 42,
    paddingHorizontal: 12,
  },
  point: {
    borderTopWidth: 8,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: me.forest,
    marginTop: -2,
  },
  controls: {
    position: 'absolute',
    bottom: 44,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  float: {
    backgroundColor: me.surface,
    minHeight: 46,
    minWidth: 46,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    ...me.shadow.pop,
  },
  status: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 95,
    gap: 8,
    flex: 1,
  },
  tray: {
    backgroundColor: me.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 12,
    ...me.shadow.pop,
  },
  trayHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 10,
  },
  title: {
    fontSize: 18,
    fontFamily: me.font.display,
    color: me.ink,
    letterSpacing: -0.5,
  },
  action: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 24,
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: me.bg2,
  },
  center: { alignItems: 'center', gap: 12, padding: 20 },
  modal: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(3,25,22,0.42)',
  },
  sheet: {
    padding: 20,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    backgroundColor: me.surface,
    maxHeight: '90%',
    gap: 12,
  },
  choice: {
    minHeight: 50,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: me.line2,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    paddingTop: 10,
  },
  dot: { width: 6, height: 6, borderRadius: 4, backgroundColor: me.line },
});
