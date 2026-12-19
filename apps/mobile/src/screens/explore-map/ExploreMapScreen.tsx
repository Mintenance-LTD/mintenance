/**
 * ExploreMapScreen - Job Discovery Map for Contractors
 *
 * Full-bleed map with floating search bar, category pills,
 * price-tag markers, and budget-first preview card.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import {
  formatCurrency,
  formatCurrencyRange,
} from '../../utils/formatCurrency';
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Animated,
  Easing,
  Image,
  StatusBar,
  FlatList,
  Platform,
} from 'react-native';
import type { NativeSyntheticEvent, NativeScrollEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { JobsStackParamList } from '../../navigation/types';
import { goToTab } from '../../navigation/hooks';
import MapView, { Circle, Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import {
  StagingStreetMap,
  stagingStreets,
  type StreetHandle,
} from '../../components/map/StagingStreetMap';
import type { Bounds } from '../../components/map/streetProjection';
import { StagingJobPins } from './components/StagingJobPins';
import { DiscoveryFilters } from './components/DiscoveryFilters';
import { useCoverageAreas } from './useCoverageAreas';
import { Ionicons } from '@expo/vector-icons';
// `Circle` is already taken by react-native-maps' map overlay — alias the SVG
// one so the match ring and the coverage circles can coexist.
import Svg, { Circle as SvgCircle } from 'react-native-svg';
import {
  useExploreMapViewModel,
  type JobMapItem,
} from './viewmodels/ExploreMapViewModel';
import { formatMilesFromKm } from '@mintenance/shared';
import { me } from '../../design-system/mint-editorial';
import { styles, CARD_WIDTH, CATEGORY_MARKERS, CATEGORIES } from './styles';
import { DEFAULT_MATCH_RADIUS_KM } from './constants';
import { shouldRenderNativeMap as shouldRenderNativeMapUtil } from '../../utils/mapAvailability';

// Force Google Maps only on Android (iOS uses Apple Maps, no key needed).
const MAP_PROVIDER = Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined;

// The search radius stated in the empty state, in the UI's unit (miles),
// derived from the km constant the query actually uses.

// 2026-05-27 audit-77 P2: empty-state pill that floats above the
// carousel zone when there are zero discoverable jobs in the
// current radius. Live data shows 4 posted/unassigned jobs total
// but 2 sit ~142km outside the 25km London default; without a
// guidance state the contractor sees a blank map + "0 jobs" pill
// and doesn't know whether to zoom out, change category, or move
// the area. Kept local — the styles are specific to this overlay.
const emptyStateStyles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  card: {
    backgroundColor: me.surface,
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 16,
    maxWidth: 420,
    width: '100%',
    ...me.shadow.pop,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: me.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: me.ink,
    marginBottom: 4,
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
    color: me.ink2,
    marginBottom: 10,
  },
  ctaRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  ctaButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: me.brand,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  ctaButtonSecondary: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: me.bg2,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: me.line,
  },
  ctaText: {
    color: me.onBrand,
    fontSize: 12,
    fontWeight: '700',
  },
  ctaTextSecondary: {
    color: me.ink,
    fontSize: 12,
    fontWeight: '700',
  },
});

// 2026-05-27 audit-72 P1: full-screen verification-blocked card for
// pending contractors who hit /api/jobs/discover before admin approval.
// Styles kept local — this is a one-off layout that shouldn't leak
// into the shared explore-map sheet.
const verificationBlockedStyles = StyleSheet.create({
  wrapper: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: me.bg2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    zIndex: 20,
  },
  card: {
    backgroundColor: me.surface,
    borderRadius: 18,
    padding: 24,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    ...me.shadow.pop,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: me.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: me.ink,
    textAlign: 'center',
    marginBottom: 6,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    color: me.ink2,
    textAlign: 'center',
    marginBottom: 18,
  },
  cta: {
    backgroundColor: me.brand,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  ctaText: {
    color: me.onBrand,
    fontSize: 14,
    fontWeight: '700',
  },
});

// 2026-05-24 audit-26 P2: "Search this area" pill styles kept local
// to this file so we don't disturb the wider explore-map style export.
const searchAreaStyles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: me.ink,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    ...me.shadow.card,
  },
  label: {
    color: me.onBrand,
    fontSize: 13,
    fontWeight: '600',
  },
});

// 2026-05-26 audit-58 P2: retry banner styled as a tappable error pill.
// Sits at the same vertical zone as the "Search this area" pill but
// uses the error palette so it doesn't read as a normal control.
const errorBannerStyles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: me.errBg,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    maxWidth: '90%',
    ...me.shadow.card,
  },
  label: {
    color: me.errFg,
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
});

// Loading dots animation
const LoadingDots: React.FC = () => {
  const dot1 = useRef(new Animated.Value(0.3)).current;
  const dot2 = useRef(new Animated.Value(0.3)).current;
  const dot3 = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const animate = (dot: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(dot, {
            toValue: 1,
            duration: 300,
            easing: Easing.ease,
            useNativeDriver: true,
          }),
          Animated.timing(dot, {
            toValue: 0.3,
            duration: 300,
            easing: Easing.ease,
            useNativeDriver: true,
          }),
        ])
      );
    animate(dot1, 0).start();
    animate(dot2, 150).start();
    animate(dot3, 300).start();
  }, [dot1, dot2, dot3]);

  return (
    <View style={styles.loadingDots}>
      {[dot1, dot2, dot3].map((dot, i) => (
        <Animated.View key={i} style={[styles.dot, { opacity: dot }]} />
      ))}
    </View>
  );
};

// ── Helpers ──────────────────────────────────────────────────────────────────
// 2026-05-27 audit-72 P3: previously `new Date('').getTime()` returned
// NaN and propagated through the math as "NaNd ago" on the job card.
// The API type allows created_at: string | null, the mapper converts
// null to '', and homeowner posts before the DB column had a NOT NULL
// default may still surface this way. Fall back to a friendly label
// for any empty/invalid value.
function timeAgo(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Recently posted';
  const parsed = new Date(dateStr).getTime();
  if (!Number.isFinite(parsed)) return 'Recently posted';
  const diff = Date.now() - parsed;
  if (diff < 0) return 'Recently posted';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  // 2026-07-20 redesign: a raw "123d ago" read as "dead job" and actively
  // discouraged bids on listings that are still open. Past STALE_AFTER_DAYS
  // we state the thing that actually matters to a contractor — it's still
  // open — instead of an alarming day count. Recent jobs keep the precise
  // age, which is genuinely useful.
  if (days > STALE_AFTER_DAYS) return 'Still open';
  return `${days}d ago`;
}

/** Beyond this age the exact day count stops being useful and starts hurting. */
const STALE_AFTER_DAYS = 30;

/** Max jobs before the page-dot row degrades to a "N of M" counter. */
const DOT_LIMIT = 10;

// Urgency → left stripe colour, mirroring the web DiscoverJobCard so both
// platforms encode severity in form, not just words. Unknown/absent urgency
// gets no stripe rather than a misleading one.
const URGENCY_STRIPE: Record<string, string> = {
  emergency: me.errFg,
  urgent: me.errFg,
  high: me.errFg,
  medium: me.warnFg,
  low: me.okFg,
};

/**
 * Compact match ring — the mobile counterpart of the web DiscoverJobCard's
 * MatchRing, using the same ≥80 / ≥60 colour thresholds so a given score
 * reads identically on both platforms.
 */
const MatchRing: React.FC<{ score: number }> = ({ score }) => {
  const size = 34;
  const r = 13;
  const circ = 2 * Math.PI * r;
  const fill = (Math.min(Math.max(score, 0), 100) / 100) * circ;
  const color = score >= 80 ? me.okFg : score >= 60 ? me.warnFg : me.ink4;
  return (
    <View
      style={styles.matchRing}
      accessibilityLabel={`${score} percent match`}
    >
      <Svg width={size} height={size}>
        <SvgCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={me.line2}
          strokeWidth={3}
          fill='none'
        />
        <SvgCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={3}
          fill='none'
          strokeDasharray={`${fill} ${circ - fill}`}
          strokeLinecap='round'
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Text style={[styles.matchRingText, { color }]}>{score}</Text>
    </View>
  );
};

// ── Carousel Card ────────────────────────────────────────────────────────────
// 2026-07-20 redesign (user-approved mockup): photo-first card — posting
// photo on top with the budget on a dark scrim, urgency badge, "1/N"
// photo chip — and the WHOLE card body opens the job detail (previously
// only the small Details button did; tapping the body just re-selected
// the already-selected job, a near no-op that read as broken). Quick
// Bid / Details remain as inner buttons that stop propagation.
const CarouselCard: React.FC<{
  job: JobMapItem;
  isSelected: boolean;
  onPress: () => void;
  onBid: () => void;
  onDetails: () => void;
}> = ({ job, isSelected, onPress, onBid, onDetails }) => {
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  const amt = job.budget_max ?? job.budget_min ?? job.budget;
  const budgetText =
    job.budget_min && job.budget_max && job.budget_max !== job.budget_min
      ? formatCurrencyRange(job.budget_min, job.budget_max)
      : amt
        ? formatCurrency(amt)
        : 'Budget to discuss';
  // Null-safe toLowerCase: a job row with category=NULL would crash the
  // whole map (TypeError propagates up FlatList into MapView) — which
  // is one candidate cause of the user-reported "every time I click
  // Find Jobs the app crashes".
  const catKey = (job.category ?? 'general').toLowerCase();
  const catMarker = CATEGORY_MARKERS[catKey] ??
    CATEGORY_MARKERS.general ?? { icon: 'construct' as const, bg: '#6B7280' };
  // Stripe last in the style array so it survives the selected state's
  // all-sides borderColor.
  const stripe = URGENCY_STRIPE[(job.urgency ?? '').toLowerCase()];
  const isUrgent = job.urgency === 'emergency' || job.urgency === 'urgent';

  return (
    <Pressable
      style={[
        styles.carouselCard,
        isSelected && styles.carouselCardSelected,
        stripe ? { borderLeftWidth: 4, borderLeftColor: stripe } : null,
      ]}
      onPress={onPress}
      accessibilityRole='button'
      accessibilityLabel={`Open details for ${job.title}`}
    >
      <View>
        {job.photoUrl && brokenPhoto !== job.photoUrl ? (
          <Image
            source={{ uri: job.photoUrl }}
            onError={() => setBrokenPhoto(job.photoUrl ?? null)}
            style={styles.carouselPhoto}
            resizeMode='cover'
          />
        ) : (
          // Photo-less jobs keep the same header height with the
          // category icon on its tinted colour, so cards don't jump
          // between two layouts as the contractor swipes.
          <View
            style={[
              styles.carouselPhotoPlaceholder,
              { backgroundColor: '#104d43', overflow: 'hidden' },
            ]}
          >
            {[0, 1, 2, 3].map((n) => (
              <View
                key={n}
                style={{
                  position: 'absolute',
                  width: 120 + n * 36,
                  height: 120 + n * 36,
                  borderRadius: 60 + n * 18,
                  right: 3 - n * 18,
                  top: -23 - n * 18,
                  borderWidth: 1,
                  borderColor: '#487e70',
                }}
              />
            ))}
            <View
              style={{
                position: 'absolute',
                top: 12,
                right: 38,
                width: 50,
                height: 50,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 25,
                backgroundColor: '#D5F4DA',
              }}
            >
              <Ionicons name={catMarker.icon} size={26} color='#105849' />
            </View>
            <Text
              numberOfLines={1}
              style={{
                position: 'absolute',
                top: 24,
                left: 16,
                right: 108,
                fontSize: 18,
                fontWeight: '700',
                textTransform: 'capitalize',
                color: me.onBrand,
              }}
            >
              {catKey.replace(/_/g, ' ')}
            </Text>
          </View>
        )}
        {job.photoUrl && brokenPhoto !== job.photoUrl && job.photoCount > 1 && (
          <View style={styles.carouselPhotoCountChip}>
            <Ionicons name='images' size={10} color={me.ink} />
            <Text style={styles.carouselPhotoCountText}>
              1/{job.photoCount}
            </Text>
          </View>
        )}
        <View style={styles.carouselPhotoScrim}>
          <Text style={styles.carouselScrimBudget}>{budgetText}</Text>
          {isUrgent && (
            <View
              style={[
                styles.carouselUrgencyBadge,
                { backgroundColor: me.errFg },
              ]}
            >
              <Text style={styles.carouselUrgencyBadgeText}>Urgent</Text>
            </View>
          )}
        </View>
      </View>
      <View style={styles.carouselBody}>
        <View style={styles.carouselCardHeader}>
          <Text style={styles.carouselTitle} numberOfLines={1}>
            {job.title}
          </Text>
          {job.matchScore != null && <MatchRing score={job.matchScore} />}
        </View>
        <View style={styles.carouselMetaRow}>
          <Text style={styles.carouselMeta}>
            {/* job.distance is km (as stored/queried); the UI speaks miles. */}
            {formatMilesFromKm(job.distance)} · {timeAgo(job.created_at)}
          </Text>
          {job.hasAiAssessment && (
            <View style={styles.carouselAiPill}>
              <Ionicons name='sparkles' size={10} color={me.infoFg} />
              <Text style={styles.carouselAiText}>AI</Text>
            </View>
          )}
        </View>
        <View style={styles.carouselActions}>
          <TouchableOpacity
            style={styles.carouselBidBtn}
            accessibilityRole='button'
            onPress={(e) => {
              e.stopPropagation();
              onBid();
            }}
            activeOpacity={0.7}
          >
            <Ionicons name='flash' size={13} color={me.onBrand} />
            <Text style={styles.carouselBidText}>Quick Bid</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.carouselDetailsBtn}
            accessibilityRole='button'
            onPress={(e) => {
              e.stopPropagation();
              onDetails();
            }}
            activeOpacity={0.7}
          >
            <Text style={styles.carouselDetailsText}>Details</Text>
            <Ionicons name='arrow-forward' size={12} color={me.ink} />
          </TouchableOpacity>
        </View>
      </View>
    </Pressable>
  );
};

interface ExploreMapScreenProps {
  returnToDiscovery?: boolean;
  onBackToList?: () => void;
}

export const ExploreMapScreen: React.FC<ExploreMapScreenProps> = ({
  onBackToList,
  returnToDiscovery = false,
}) => {
  const insets = useSafeAreaInsets();
  const viewModel = useExploreMapViewModel();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listRequested, setListRequested] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(insets.top + 120);
  const [carouselHeight, setCarouselHeight] = useState(236);
  const [emptyCardHeight, setEmptyCardHeight] = useState(224);
  const resultsReady =
    viewModel.regionResolved &&
    !viewModel.loading &&
    !viewModel.verificationRequired &&
    !viewModel.errorMessage;
  const showEmptyCard = resultsReady && viewModel.jobs.length === 0;
  const controlsBottom =
    insets.bottom +
    (viewModel.jobs.length > 0
      ? carouselHeight + 24
      : showEmptyCard
        ? emptyCardHeight + 40
        : 24);
  const navigation =
    useNavigation<NativeStackNavigationProp<JobsStackParamList>>();
  const mapRef = useRef<MapView>(null);
  const carouselRef = useRef<FlatList<JobMapItem>>(null);
  // 2026-05-27 audit-79 P2: read both the JS env var AND the
  // build-time `extra.androidGoogleMapsConfigured` flag so the JS
  // guard agrees with the native AndroidManifest (an EAS build
  // configured with only the non-public GOOGLE_MAPS_API_KEY secret
  // had a valid Maps key in the manifest but the runtime fell back
  // to "Map unavailable").
  const mapEnabled = stagingStreets || shouldRenderNativeMapUtil();
  const streets = useRef<StreetHandle>(null);
  const focusMap = useCallback(
    (region: Bounds) => {
      mapRef.current?.animateToRegion(region, 300);
      if (streets.current) {
        streets.current.focus(region);
        viewModel.handleRegionChange(region);
      }
    },
    [viewModel.handleRegionChange]
  );
  // A new GPS fix supersedes a manual pan, even at the same coordinates.
  const previousLocation = useRef(viewModel.userLocation);
  useEffect(() => {
    if (
      viewModel.userLocation &&
      previousLocation.current !== viewModel.userLocation
    ) {
      streets.current?.focus({
        ...viewModel.region,
        ...viewModel.userLocation,
      });
    }
    previousLocation.current = viewModel.userLocation;
  }, [viewModel.userLocation, viewModel.region]);
  const listMode = listRequested || !mapEnabled;

  // 2026-07-17: draw the contractor's configured coverage on the map
  // and, when neither saved profile coords nor GPS resolved a
  // viewport, fall back to their primary service area instead of the
  // generic London default. Decorative + best-effort.
  const coverageAreas = useCoverageAreas(mapEnabled);
  const coverageViewportApplied = useRef(false);
  useEffect(() => {
    const primary = coverageAreas[0];
    if (
      coverageViewportApplied.current ||
      viewModel.userLocation !== null ||
      !primary ||
      !viewModel.regionResolved
    ) {
      return;
    }
    coverageViewportApplied.current = true;
    focusMap({
      latitude: primary.centerLatitude,
      longitude: primary.centerLongitude,
      // Frame the whole coverage circle: delta ≈ diameter in degrees
      // with ~30% margin.
      latitudeDelta: Math.max((primary.radiusKm * 2.6) / 111.32, 0.05),
      longitudeDelta: Math.max((primary.radiusKm * 2.6) / 111.32, 0.05),
    });
  }, [
    coverageAreas,
    viewModel.userLocation,
    viewModel.regionResolved,
    focusMap,
  ]);

  // 2026-05-24 audit-38 P2: refetch jobs every time the map regains
  // focus. Previously, after a contractor submitted a bid from
  // BidSubmissionScreen and tapped goBack, the map's local state
  // still showed the just-bid job — /api/jobs/discover already
  // excludes own-bid jobs server-side, so a fresh fetch resolves
  // it cleanly. This also covers the cases of returning from
  // JobDetails after acceptance/cancellation, navigating away to
  // another tab and back, etc.
  //
  // 2026-05-26 audit-49 P0: the dep array was [viewModel] — the view
  // model object is a fresh reference on every render (the hook
  // returns a new object literal). refreshJobs toggles `loading`
  // which re-renders, which produces a new viewModel reference,
  // which fires useFocusEffect again. That hammered /api/jobs/discover
  // in a tight loop and produced the "Find a Job crashed" reports.
  // Depend on the stable callback instead — refreshJobs is memoized
  // inside the view model. Stash it in a ref so the effect closure
  // doesn't recapture each render.
  const refreshJobsRef = useRef(viewModel.refreshJobs);
  refreshJobsRef.current = viewModel.refreshJobs;
  useFocusEffect(
    useCallback(() => {
      refreshJobsRef.current();
    }, [])
  );

  const handleCarouselScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / (CARD_WIDTH + 12));
    const job = viewModel.jobs[index];
    if (job && job.id !== viewModel.selectedJob?.id) {
      viewModel.handleJobSelect(job);
      // Finiteness guard: lat/lng arrive from a NUMERIC column and have
      // historically come back as strings — passing one of those to
      // animateToRegion crashes the native MapView module on Android.
      if (Number.isFinite(job.latitude) && Number.isFinite(job.longitude)) {
        focusMap({
          latitude: job.latitude,
          longitude: job.longitude,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        });
      }
    }
  };

  // 2026-05-23 audit: ExploreMapScreen is mounted in two places —
  // (a) as a JobsStack screen reached from the Jobs tab, and
  // (b) inline inside the contractor AddTab via AddActionScreen.
  // The previous `navigation.navigate('JobDetails'/'BidSubmission')`
  // calls only resolved in case (a). From the AddTab context they
  // were no-ops (the route names don't exist on the tab navigator),
  // so contractors using "Find Jobs" couldn't open Details or
  // Quick Bid. goToTab() traverses parents to find JobsTab, then
  // pushes the nested screen — works from both mount sites.
  const handleViewDetails = (jobId: string) => {
    viewModel.handleJobSelect(null);
    goToTab(navigation, 'JobsTab', {
      screen: 'JobDetails',
      params: { jobId, ...(returnToDiscovery ? { returnToDiscovery } : {}) },
    });
  };

  const handleBidNow = (jobId: string) => {
    viewModel.handleJobSelect(null);
    goToTab(navigation, 'JobsTab', {
      screen: 'BidSubmission',
      params: { jobId, ...(returnToDiscovery ? { returnToDiscovery } : {}) },
    });
  };

  const categorySubtitle = viewModel.selectedCategory
    ? viewModel.selectedCategory.charAt(0).toUpperCase() +
      viewModel.selectedCategory.slice(1)
    : 'All trades';

  // Index the page indicator highlights. No selection yet = first card
  // (the carousel rests at offset 0). findIndex can return -1 briefly
  // after a refetch replaces the array — clamp so the indicator never
  // vanishes mid-swap.
  const activeJobIndex = Math.max(
    0,
    viewModel.selectedJob
      ? viewModel.jobs.findIndex((j) => j.id === viewModel.selectedJob?.id)
      : 0
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle='dark-content' />

      {/* FULL-BLEED MAP — fills entire screen */}
      {!listMode ? (
        viewModel.regionResolved && stagingStreets ? (
          <View
            style={[
              StyleSheet.absoluteFill,
              { top: headerHeight, bottom: controlsBottom - 16 },
            ]}
          >
            <StagingStreetMap
              ref={streets}
              region={viewModel.region}
              base={viewModel.userLocation}
              gps={viewModel.locationGranted}
              zones={coverageAreas}
              onMove={viewModel.handleRegionChange}
            >
              {(position, visible, frame) => (
                <StagingJobPins
                  jobs={viewModel.jobs}
                  activeIndex={activeJobIndex}
                  position={position}
                  frame={frame}
                  onSelect={(index, cluster) => {
                    const job = viewModel.jobs[index];
                    if (!job) return;
                    viewModel.handleJobSelect(job);
                    carouselRef.current?.scrollToOffset({
                      offset: index * (CARD_WIDTH + 12),
                      animated: true,
                    });
                    if (cluster) {
                      const region = {
                        latitude: job.latitude,
                        longitude: job.longitude,
                        latitudeDelta: Math.max(
                          visible.latitudeDelta / 3,
                          0.003
                        ),
                        longitudeDelta: Math.max(
                          visible.longitudeDelta / 3,
                          0.003
                        ),
                      };
                      focusMap(region);
                    }
                  }}
                />
              )}
            </StagingStreetMap>
          </View>
        ) : viewModel.regionResolved ? (
          <MapView
            ref={mapRef}
            provider={MAP_PROVIDER}
            style={StyleSheet.absoluteFill}
            region={viewModel.region}
            onRegionChangeComplete={viewModel.handleRegionChange}
            onPress={() => viewModel.handleJobSelect(null)}
            showsUserLocation={viewModel.locationGranted}
            showsMyLocationButton={false}
            userInterfaceStyle='light'
            showsPointsOfInterest={false}
          >
            {/* Coverage overlay — the contractor's active service
                areas (matches the notify-audience gating radius:
                max_distance_km over radius_km). */}
            {coverageAreas.map((area) => (
              <Circle
                key={area.id}
                center={{
                  latitude: area.centerLatitude,
                  longitude: area.centerLongitude,
                }}
                radius={area.radiusKm * 1000}
                strokeColor={me.brand}
                strokeWidth={1}
                fillColor={`${me.brand}14`}
                zIndex={1}
              />
            ))}

            {/* Contractor location pin */}
            {viewModel.userLocation && (
              <Marker
                coordinate={viewModel.userLocation}
                anchor={{ x: 0.5, y: 0.5 }}
                zIndex={100}
              >
                <View style={styles.userMarker}>
                  <View style={styles.userMarkerInner}>
                    <Ionicons name='person' size={14} color='#FFFFFF' />
                  </View>
                  <Text style={styles.userMarkerLabel}>You</Text>
                </View>
              </Marker>
            )}

            {viewModel.jobs.map((job) => {
              // Defensive guards — any of these can crash react-native-maps
              // mid-render: null category → TypeError on toLowerCase(),
              // NaN/undefined lat-lng → native Marker throws on coord parse.
              // Skipping an invalid row is preferable to crashing the whole
              // Find Jobs tab.
              const lat =
                typeof job.latitude === 'number' &&
                Number.isFinite(job.latitude)
                  ? job.latitude
                  : null;
              const lng =
                typeof job.longitude === 'number' &&
                Number.isFinite(job.longitude)
                  ? job.longitude
                  : null;
              if (lat === null || lng === null) return null;
              const isSelected = viewModel.selectedJob?.id === job.id;
              const catKey = (job.category ?? 'general').toLowerCase();
              const cat = CATEGORY_MARKERS[catKey] ??
                CATEGORY_MARKERS.general ?? {
                  icon: 'construct' as const,
                  bg: '#6B7280',
                };
              // 2026-05-23 audit-14: live DB stores 'emergency' as the
              // top-tier urgency (per the `jobs.urgency` CHECK constraint
              // — same set used by the tenant-report fix in audit-13).
              // The legacy 'urgent' string is gone from the data model.
              // Accepting either keeps any in-flight legacy rows working
              // while ensuring real emergency jobs get the pulse ring.
              const isUrgent =
                job.urgency === 'emergency' || job.urgency === 'urgent';

              return (
                <Marker
                  key={job.id}
                  coordinate={{ latitude: lat, longitude: lng }}
                  onPress={() => {
                    viewModel.handleJobSelect(job);
                    const index = viewModel.jobs.findIndex(
                      (j) => j.id === job.id
                    );
                    // 2026-05-26 audit-49 P1: scrollToIndex without
                    // getItemLayout can throw when the target card hasn't
                    // been measured yet. Wrap in try/catch and fall back
                    // to scrollToOffset, which doesn't need layout info.
                    // CARD_WIDTH + 12 mirrors the snapToInterval used on
                    // the carousel FlatList, so the offset lands the
                    // selected card in the same position.
                    if (index >= 0 && carouselRef.current) {
                      try {
                        carouselRef.current.scrollToIndex({
                          index,
                          animated: true,
                        });
                      } catch {
                        carouselRef.current.scrollToOffset({
                          offset: index * (CARD_WIDTH + 12),
                          animated: true,
                        });
                      }
                    }
                  }}
                  anchor={{ x: 0.5, y: 1 }}
                >
                  <View style={styles.markerWrapper}>
                    {/* Outer ring when selected */}
                    <View
                      style={[
                        styles.markerPin,
                        { backgroundColor: isSelected ? '#FFFFFF' : cat.bg },
                        isSelected && { borderColor: cat.bg, borderWidth: 3 },
                      ]}
                    >
                      <Ionicons
                        name={cat.icon}
                        size={isSelected ? 18 : 16}
                        color={isSelected ? cat.bg : me.onBrand}
                      />
                    </View>
                    {/* Arrow */}
                    <View
                      style={[
                        styles.markerArrow,
                        { borderTopColor: isSelected ? '#FFFFFF' : cat.bg },
                      ]}
                    />
                    {/* Urgent pulse dot */}
                    {isUrgent && <View style={styles.urgentDot} />}
                  </View>
                </Marker>
              );
            })}
          </MapView>
        ) : (
          // Resolving the contractor's region (saved coords / GPS). Show a
          // spinner instead of the London default flashing underneath.
          <View style={styles.mapUnavailable} pointerEvents='none'>
            <ActivityIndicator size='large' color={me.brand} />
            <Text style={styles.mapUnavailableTitle}>
              Finding jobs near you…
            </Text>
          </View>
        )
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: me.bg, paddingTop: headerHeight },
          ]}
        >
          {!mapEnabled && (
            <Text style={{ padding: 10, color: me.ink2, textAlign: 'center' }}>
              Map unavailable
            </Text>
          )}
          {viewModel.jobs.length > 0 && (
            <FlatList
              testID='discover-list'
              data={viewModel.jobs}
              keyExtractor={(job) => job.id}
              contentContainerStyle={{
                padding: 16,
                paddingBottom: insets.bottom + 28,
                gap: 18,
                alignItems: 'center',
              }}
              renderItem={({ item }) => (
                <CarouselCard
                  job={item}
                  isSelected={false}
                  onPress={() => handleViewDetails(item.id)}
                  onBid={() => handleBidNow(item.id)}
                  onDetails={() => handleViewDetails(item.id)}
                />
              )}
            />
          )}
        </View>
      )}

      {/* ── FLOATING TOP BAR ─────────────────────────────────────────────── */}
      <View
        testID={resultsReady ? 'discovery-results-ready' : undefined}
        accessibilityElementsHidden={viewModel.verificationRequired}
        importantForAccessibility={
          viewModel.verificationRequired ? 'no-hide-descendants' : 'auto'
        }
        onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        style={[styles.topBar, { paddingTop: insets.top + 8 }]}
      >
        {/* Back + Search pill row. The back arrow only renders when it
            can actually do something — as the contractor centre-tab
            ROOT (AppNavigator AddTab) there is no onBackToList and
            nothing to pop, so the arrow was permanently dead
            (2026-07-31 back-button audit P1-3). */}
        <View style={styles.searchRow}>
          {(onBackToList || navigation.canGoBack()) && (
            <TouchableOpacity
              style={styles.backButton}
              onPress={onBackToList || (() => navigation.goBack())}
              accessibilityRole='button'
              accessibilityLabel='Back to list'
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name='arrow-back' size={20} color={me.ink} />
            </TouchableOpacity>
          )}
          <View style={styles.searchPill}>
            <Ionicons name='compass-outline' size={22} color={me.brand} />
            <View style={styles.searchTextWrap}>
              <Text
                testID='discover-heading'
                style={styles.searchTitle}
                numberOfLines={1}
              >
                {listMode ? 'Discover jobs' : 'Find work on the map'}
              </Text>
              <Text style={styles.searchSubtitle} numberOfLines={1}>
                {viewModel.searchQuery || categorySubtitle} ·{' '}
                {viewModel.jobCount} job
                {viewModel.jobCount !== 1 ? 's' : ''}
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.filterBtn,
                viewModel.searchQuery ? { backgroundColor: me.brand } : null,
              ]}
              onPress={() => {
                viewModel.handleFilterPress();
                setFiltersOpen(true);
              }}
              accessibilityRole='button'
              accessibilityLabel='Open filters'
            >
              <Ionicons
                name='options-outline'
                size={20}
                color={viewModel.searchQuery ? me.onBrand : me.ink}
              />
            </TouchableOpacity>
          </View>
          {mapEnabled && (
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => setListRequested((v) => !v)}
              accessibilityRole='button'
              accessibilityLabel={listMode ? 'Show job map' : 'Show job list'}
            >
              <Ionicons
                name={listMode ? 'map-outline' : 'list-outline'}
                size={23}
                color={me.brand}
              />
            </TouchableOpacity>
          )}
        </View>

        {/* Category pills — horizontal scroll */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryScroll}
          style={styles.categoryRow}
        >
          {listMode && (
            <TouchableOpacity
              accessibilityRole='button'
              accessibilityLabel='Find jobs near my location'
              style={emptyStateStyles.ctaButtonSecondary}
              onPress={viewModel.centerOnUser}
            >
              <Ionicons name='navigate' size={16} color={me.brand} />
              <Text style={emptyStateStyles.ctaTextSecondary}>Near me</Text>
            </TouchableOpacity>
          )}
          {!listMode && coverageAreas[0] && (
            <TouchableOpacity
              accessibilityRole='button'
              accessibilityLabel='Show saved service area on map'
              style={emptyStateStyles.ctaButtonSecondary}
              onPress={() => {
                const area = coverageAreas[0];
                if (!area) return;
                const region = {
                  latitude: area.centerLatitude,
                  longitude: area.centerLongitude,
                  latitudeDelta: Math.max((area.radiusKm * 2.6) / 111.32, 0.05),
                  longitudeDelta: Math.max(
                    (area.radiusKm * 2.6) / 111.32,
                    0.05
                  ),
                };
                if (!stagingStreets) viewModel.handleRegionChange(region);
                focusMap(region);
              }}
            >
              <Ionicons name='business-outline' size={16} color={me.brand} />
              <Text style={emptyStateStyles.ctaTextSecondary}>My coverage</Text>
            </TouchableOpacity>
          )}
          {CATEGORIES.map((cat) => {
            const isActive = viewModel.selectedCategory === cat.id;
            return (
              <TouchableOpacity
                key={cat.id ?? 'all'}
                style={[
                  styles.categoryPill,
                  isActive && styles.categoryPillActive,
                ]}
                onPress={() => viewModel.handleCategorySelect(cat.id)}
                accessibilityRole='button'
                accessibilityState={{ selected: isActive }}
              >
                <Ionicons
                  name={cat.icon}
                  size={14}
                  color={isActive ? me.onBrand : me.ink2}
                />
                <Text
                  style={[
                    styles.categoryPillText,
                    isActive && styles.categoryPillTextActive,
                  ]}
                >
                  {cat.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {filtersOpen && !viewModel.verificationRequired && (
        <DiscoveryFilters
          query={viewModel.searchQuery}
          category={viewModel.selectedCategory}
          onClose={() => setFiltersOpen(false)}
          onApply={(q, cat) => {
            viewModel.handleSearch(q);
            viewModel.handleCategorySelect(cat);
            viewModel.handleJobSelect(null);
            carouselRef.current?.scrollToOffset({ offset: 0, animated: false });
            setFiltersOpen(false);
          }}
        />
      )}
      {/* ── MAP OVERLAYS ─────────────────────────────────────────────────── */}

      {/* Loading dots */}
      {viewModel.loading && (
        <View style={styles.loadingOverlay}>
          <LoadingDots />
        </View>
      )}

      {/* 2026-05-27 audit-72 P1: pending contractor sees the
          verification-blocked card instead of an empty marketplace.
          The viewModel sets this flag when /api/jobs/discover returns
          { jobs: [], code: 'CONTRACTOR_NOT_VERIFIED' }. CTA deep-links
          to ProfileTab → VerificationStatus where the next step in
          the verification flow lives. */}
      {viewModel.verificationRequired && !viewModel.loading && (
        <View style={verificationBlockedStyles.wrapper}>
          <View style={verificationBlockedStyles.card}>
            <View style={verificationBlockedStyles.iconWrap}>
              <Ionicons name='shield-checkmark' size={28} color={me.brand} />
            </View>
            <Text style={verificationBlockedStyles.title}>
              Finish verification to start bidding
            </Text>
            <Text style={verificationBlockedStyles.body}>
              We&apos;re reviewing your credentials. Once your account is
              verified, you&apos;ll see jobs near you here and can place bids.
            </Text>
            <TouchableOpacity
              style={verificationBlockedStyles.cta}
              onPress={() =>
                goToTab(navigation, 'ProfileTab', {
                  screen: 'VerificationStatus',
                })
              }
              accessibilityRole='button'
              accessibilityLabel='Continue verification'
              activeOpacity={0.85}
            >
              <Text style={verificationBlockedStyles.ctaText}>
                Continue verification
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 2026-05-26 audit-58 P2: surface real /api/jobs/discover failures
          instead of showing the same empty state as "no jobs in this
          area". Tapping the banner re-fires the query. */}
      {viewModel.errorMessage && !viewModel.loading && (
        <View
          style={[errorBannerStyles.wrapper, { bottom: insets.bottom + 68 }]}
          pointerEvents='box-none'
        >
          <TouchableOpacity
            style={errorBannerStyles.pill}
            onPress={viewModel.refreshJobs}
            accessibilityRole='button'
            accessibilityLabel='Retry loading jobs'
            activeOpacity={0.8}
          >
            <Ionicons name='alert-circle' size={14} color={me.errFg} />
            <Text style={errorBannerStyles.label}>
              {viewModel.errorMessage}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 2026-05-24 audit-26 P2: "Search this area" button. The
          viewModel already tracks `hasPanned` (true once the
          contractor has dragged the map away from the auto-loaded
          region) and exposes `searchInRegion()` which re-queries the
          job list using the current region centre + a derived radius.
          Without a visible control nothing actually invoked it, so
          panning the map silently kept showing stale-area results.
          Anchored above the carousel + bottom pills so it never
          overlaps. */}
      {!listMode && viewModel.hasPanned && !viewModel.loading && (
        <View
          style={[
            searchAreaStyles.wrapper,
            {
              // 260 (pills) + pill height + gap — the photo header made
              // the card ~50px taller than the old text-only layout.
              bottom: controlsBottom + 52,
            },
          ]}
          pointerEvents='box-none'
        >
          <TouchableOpacity
            style={searchAreaStyles.pill}
            onPress={viewModel.searchInRegion}
            accessibilityRole='button'
            accessibilityLabel='Search this area'
            activeOpacity={0.8}
          >
            <Ionicons name='refresh' size={14} color={me.onBrand} />
            <Text style={searchAreaStyles.label}>Search this area</Text>
          </TouchableOpacity>
        </View>
      )}

      {!listMode && (
        <>
          {/* Job count pill — bottom left (raised above carousel) */}
          <View
            style={[
              styles.jobCountPill,
              {
                bottom: controlsBottom,
              },
            ]}
          >
            <Text style={styles.jobCountText}>
              {viewModel.jobCount} job{viewModel.jobCount !== 1 ? 's' : ''}
            </Text>
          </View>

          {/* My location button (raised above carousel) */}
          <TouchableOpacity
            style={[
              styles.locationButton,
              {
                bottom: controlsBottom,
              },
            ]}
            accessibilityRole='button'
            accessibilityLabel='Center on my location'
            onPress={viewModel.centerOnUser}
          >
            <Ionicons name='navigate' size={20} color={me.brand} />
          </TouchableOpacity>
        </>
      )}
      {/* 2026-05-27 audit-77 P2: empty-state guidance card. Renders
          only when we have a successful zero-result fetch — not for
          loading, verification-blocked, or API-error states (those
          have their own overlays). Live data has 4 posted jobs but
          2 are 142km outside the 25km default radius — without this
          card the contractor saw a blank map + "0 jobs" pill and
          had to guess whether to zoom out / change category / move
          the area. CTAs surface the three actionable next steps. */}
      {!viewModel.loading &&
        !viewModel.verificationRequired &&
        !viewModel.errorMessage &&
        viewModel.jobs.length === 0 && (
          <View
            testID='map-empty-card'
            onLayout={(event) =>
              setEmptyCardHeight(event.nativeEvent.layout.height)
            }
            style={[emptyStateStyles.wrapper, { bottom: insets.bottom + 24 }]}
            pointerEvents='box-none'
          >
            <View style={emptyStateStyles.card}>
              <Text style={emptyStateStyles.title}>
                {viewModel.searchQuery
                  ? 'No matching jobs'
                  : 'No jobs in this area'}
              </Text>
              {!!viewModel.searchQuery && (
                <TouchableOpacity
                  onPress={() => viewModel.handleSearch('')}
                  accessibilityRole='button'
                  style={emptyStateStyles.ctaButtonSecondary}
                >
                  <Text style={emptyStateStyles.ctaTextSecondary}>
                    Clear search
                  </Text>
                </TouchableOpacity>
              )}
              {/* 2026-05-27 audit-88 P2: be honest about the search
                  radius. Without this, a contractor outside the visible
                  radius reads "No jobs in this area" as "the app is
                  broken" — when really we just stopped looking. Pan the
                  map to widen the search.
                  2026-07-20: the radius is stated in miles (the UI unit)
                  and derived from DEFAULT_MATCH_RADIUS_KM rather than
                  hardcoded, so the copy can't drift from the query. */}
              <Text style={emptyStateStyles.body}>
                {listMode
                  ? 'Try another trade or clear your search.'
                  : viewModel.selectedCategory
                    ? `No matches within ~${formatMilesFromKm(viewModel.searchRadiusKm ?? DEFAULT_MATCH_RADIUS_KM)}. Clear the trade filter or move the map.`
                    : `No matches within ~${formatMilesFromKm(viewModel.searchRadiusKm ?? DEFAULT_MATCH_RADIUS_KM)}. Move the map to search another area.`}
              </Text>
              <View style={emptyStateStyles.ctaRow}>
                {viewModel.selectedCategory ? (
                  <TouchableOpacity
                    style={emptyStateStyles.ctaButton}
                    onPress={() => viewModel.handleCategorySelect(null)}
                    accessibilityRole='button'
                    accessibilityLabel='Clear category filter'
                    activeOpacity={0.85}
                  >
                    <Ionicons
                      name='close-circle'
                      size={14}
                      color={me.onBrand}
                    />
                    <Text style={emptyStateStyles.ctaText}>Clear category</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={emptyStateStyles.ctaButtonSecondary}
                  onPress={viewModel.refreshJobs}
                  accessibilityRole='button'
                  accessibilityLabel='Search this area again'
                  activeOpacity={0.85}
                >
                  <Ionicons name='refresh' size={14} color={me.ink} />
                  <Text style={emptyStateStyles.ctaTextSecondary}>
                    Search again
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

      {/* Horizontal job card carousel */}
      {!listMode && viewModel.jobs.length > 0 && (
        <View
          onLayout={(event) =>
            setCarouselHeight(event.nativeEvent.layout.height)
          }
          style={[styles.carouselContainer, { bottom: insets.bottom + 12 }]}
        >
          <FlatList
            ref={carouselRef}
            data={viewModel.jobs}
            horizontal
            pagingEnabled={false}
            snapToInterval={CARD_WIDTH + 12}
            decelerationRate='fast'
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.carouselContent}
            keyExtractor={(item) => item.id}
            onMomentumScrollEnd={handleCarouselScroll}
            // 2026-05-26 audit-49 P1: explicit failure handler for
            // scrollToIndex. Without this, tapping a marker for a card
            // that hasn't been measured yet (off-screen, just appeared
            // after a refetch) throws and crashes Find Jobs. Card width
            // is fixed at CARD_WIDTH + 12 gap, so we can compute the
            // offset directly and recover. setTimeout 0 + a retry of
            // scrollToIndex is the RN-recommended escape hatch.
            onScrollToIndexFailed={(info) => {
              const offset = info.index * (CARD_WIDTH + 12);
              carouselRef.current?.scrollToOffset({ offset, animated: true });
              setTimeout(() => {
                try {
                  carouselRef.current?.scrollToIndex({
                    index: info.index,
                    animated: true,
                  });
                } catch {
                  // Already scrolled via offset — no-op.
                }
              }, 100);
            }}
            // CARD_WIDTH + 12 mirrors snapToInterval; declaring it as
            // getItemLayout lets RN skip the measurement pass and the
            // crash window above narrows dramatically.
            getItemLayout={(_data, index) => ({
              length: CARD_WIDTH + 12,
              offset: (CARD_WIDTH + 12) * index,
              index,
            })}
            renderItem={({ item }) => (
              <CarouselCard
                job={item}
                isSelected={viewModel.selectedJob?.id === item.id}
                // 2026-07-20 redesign: the whole card is the doorway to the
                // job detail (previously card-body tap only re-selected the
                // job — a no-op after the marker tap already had). This also
                // unifies the native-map and map-unavailable code paths,
                // which used to diverge here.
                onPress={() => handleViewDetails(item.id)}
                onBid={() => handleBidNow(item.id)}
                onDetails={() => handleViewDetails(item.id)}
              />
            )}
          />
          {/* Swipe-for-more indicator: dots while they're readable, a
              compact "N of M" counter beyond that. Driven by the same
              selected-job state the marker/carousel sync maintains. */}
          {viewModel.jobs.length > 1 && (
            <View style={styles.carouselDots} testID='carousel-dots'>
              {viewModel.jobs.length <= DOT_LIMIT ? (
                viewModel.jobs.map((j, i) => (
                  <View
                    key={j.id}
                    style={[
                      styles.carouselDot,
                      i === activeJobIndex && styles.carouselDotActive,
                    ]}
                  />
                ))
              ) : (
                <Text style={styles.carouselDotsLabel}>
                  {activeJobIndex + 1} of {viewModel.jobs.length}
                </Text>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
};
