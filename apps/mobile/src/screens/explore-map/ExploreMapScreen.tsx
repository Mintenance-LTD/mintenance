import React, { useRef, useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  ScrollView,
  ActivityIndicator,
  Keyboard,
  PanResponder,
  StyleSheet,
  Platform,
  StatusBar,
  useWindowDimensions,
} from 'react-native';
import MapView, { Marker, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { formatMilesFromKm } from '@mintenance/shared';
import { me } from '../../design-system/mint-editorial';
import { goToTab } from '../../navigation/hooks';
import type { JobsStackParamList } from '../../navigation/types';
import { shouldRenderNativeMap } from '../../utils/mapAvailability';
import {
  useExploreMapViewModel,
  type JobMapItem,
  type MapRegion,
} from './viewmodels/ExploreMapViewModel';
import { useCoverageAreas, type CoverageArea } from './useCoverageAreas';
import { OpportunityCard } from './components/OpportunityCard';
import { DiscoveryFilters, defaults } from './components/DiscoveryFilters';
import { StagingJobPins } from './components/StagingJobPins';
import {
  StagingStreetMap,
  stagingStreets,
  type StreetHandle,
} from '../../components/map/StagingStreetMap';

import { orderJobs, budget, pinGroups, urgent, coverageFor } from './results';
import {
  styles as s,
  CATEGORIES,
  CATEGORY_MARKERS,
  daylightMap,
} from './styles';
import { DEFAULT_MATCH_RADIUS_KM } from './constants';

const zoneName = (area: CoverageArea) =>
  area.name || (area.isPrimary ? 'Primary area' : 'Service area');
function areaRegion(area: CoverageArea): MapRegion {
  const span = Math.max(0.05, (area.radiusKm * 2.35) / 111.32);
  return {
    latitude: area.centerLatitude,
    longitude: area.centerLongitude,
    latitudeDelta: span,
    longitudeDelta:
      span / Math.max(0.2, Math.cos((area.centerLatitude * Math.PI) / 180)),
  };
}
export function ExploreMapScreen({
  onBackToList,
  returnToDiscovery = false,
}: {
  returnToDiscovery?: boolean;
  onBackToList?: () => void;
}) {
  const vm = useExploreMapViewModel();
  const navigation =
    useNavigation<NativeStackNavigationProp<JobsStackParamList>>();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale, scale = 1 } = useWindowDimensions();
  // Google Maps snapshots custom markers before layout on some Android devices.
  // Keep this first bitmap inside its 100 physical pixel fallback canvas.
  const pinSide = Math.min(38, Math.floor(98 / scale));
  const firstFrame = useRef(true);
  const mapEnabled = stagingStreets || shouldRenderNativeMap();
  const streets = useRef<StreetHandle>(null);
  const areas = useCoverageAreas(mapEnabled);
  const map = useRef<MapView>(null);
  const carousel = useRef<FlatList<JobMapItem>>(null);
  const [collapsed, setCollapsed] = useState(false);
  // Choose the initial presentation once. A keyboard resize must not
  // reparent the focused search field or take the user out of the map.
  const [list, setList] = useState(
    !mapEnabled || height < 540 || fontScale > 1.5
  );
  const [filters, setFilters] = useState(defaults);
  const [filterOpen, setFilterOpen] = useState(false);
  const [frame, setFrame] = useState({ width, height: height * 0.6 });
  const [viewport, setViewport] = useState<MapRegion | null>(null);
  const cameraTarget = useRef<MapRegion | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const zone = areas.findIndex((a) => a.id === zoneId);
  const selectedArea = areas[zone];
  const [tilesReady, setTilesReady] = useState(false);
  const [slowMap, setSlowMap] = useState(false);
  const showList = list || !mapEnabled;
  const blocked = vm.verificationRequired && !vm.loading;
  const resultsReady =
    vm.regionResolved &&
    !vm.loading &&
    !vm.verificationRequired &&
    !vm.errorMessage;
  useEffect(() => {
    if (showList || blocked || !vm.regionResolved) {
      setTilesReady(false);
      setSlowMap(false);
      return;
    }
    if (tilesReady) return;
    const timeout = setTimeout(() => setSlowMap(true), 10000);
    return () => clearTimeout(timeout);
  }, [showList, blocked, vm.regionResolved, tilesReady]);

  const drag = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 9 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 24) setCollapsed(true);
          if (g.dy < -24) setCollapsed(false);
        },
      }),
    []
  );
  const availableJobs = selectedArea
    ? vm.jobs.filter((job) => coverageFor(job, [selectedArea]))
    : vm.jobs;
  const jobs = orderJobs(
    availableJobs,
    filters.order,
    filters.urgent,
    filters.priced
  );
  const active = Math.max(
    0,
    jobs.findIndex((j) => j.id === vm.selectedJob?.id)
  );
  const current = jobs[active];
  const grouped = stagingStreets
    ? []
    : pinGroups(
        jobs,
        viewport ?? vm.region,
        frame.width,
        frame.height,
        current?.id
      );
  const filterCount =
    Number(filters.urgent) +
    Number(filters.priced) +
    Number(filters.order !== 'Nearest');
  const count =
    selectedArea || filters.priced || filters.urgent
      ? jobs.length
      : vm.jobCount;

  const trade = CATEGORIES.find((c) => c.id === vm.selectedCategory)?.name;
  const label = vm.selectedCategory && trade ? trade : 'All trades';
  const source = vm.userLocation
    ? vm.locationGranted
      ? 'From your location'
      : 'From your base'
    : 'From search centre';
  const refresh = useRef(vm.refreshJobs);
  refresh.current = vm.refreshJobs;
  useFocusEffect(
    useCallback(() => {
      refresh.current();
    }, [])
  );
  const showRegion = useCallback((next: MapRegion) => {
    cameraTarget.current = next;
    setViewport(next);
    map.current?.animateToRegion(next, 300);
    streets.current?.focus(next);
  }, []);
  useEffect(() => {
    if (
      !firstFrame.current ||
      !tilesReady ||
      vm.loading ||
      showList ||
      !vm.regionResolved ||
      !current
    )
      return;
    firstFrame.current = false;
    if (stagingStreets && jobs.length > 1 && !vm.hasPanned && !selectedArea) {
      fitResults();
      return;
    }
    if (vm.hasPanned || selectedArea || jobs.length !== 1 || !vm.userLocation)
      return;
    const dy = Math.abs(current.latitude - vm.userLocation.latitude);
    const dx = Math.abs(current.longitude - vm.userLocation.longitude);
    const span = Math.max(0.022, dy * 2.8, dx * 2.8);
    if (!Number.isFinite(span) || span >= vm.region.latitudeDelta) return;
    showRegion({
      latitude: (current.latitude + vm.userLocation.latitude) / 2,
      longitude: (current.longitude + vm.userLocation.longitude) / 2,
      latitudeDelta: span,
      longitudeDelta: span,
    });
  }, [
    tilesReady,
    vm.loading,
    vm.regionResolved,
    vm.hasPanned,
    vm.userLocation,
    vm.region.latitudeDelta,
    showList,
    current,
    selectedArea,
    jobs.length,
    showRegion,
  ]);
  const fitResults = () => {
    const valid = jobs.filter(
      (j) => Number.isFinite(j.latitude) && Number.isFinite(j.longitude)
    );
    if (!valid.length) return;
    const lats = valid.map((j) => j.latitude),
      lngs = valid.map((j) => j.longitude);
    const north = Math.max(...lats),
      south = Math.min(...lats),
      east = Math.max(...lngs),
      west = Math.min(...lngs);
    showRegion({
      latitude: (north + south) / 2,
      longitude: (east + west) / 2,
      latitudeDelta: Math.max(0.022, (north - south) * 1.8),
      longitudeDelta: Math.max(0.022, (east - west) * 1.65),
    });
  };
  const showArea = (index: number) => {
    const area = areas[index];
    if (!area) return;
    setZoneId(area.id);
    setCollapsed(false);
    const next = areaRegion(area);
    showRegion(next);
    vm.searchInRegion({ ...next, coverageRadiusKm: area.radiusKm });
  };
  const leaveCoverage = () => {
    setZoneId(null);
    const origin =
      vm.userLocation ??
      (selectedArea && {
        latitude: selectedArea.centerLatitude,
        longitude: selectedArea.centerLongitude,
      });
    const next = {
      latitude: origin?.latitude ?? vm.region.latitude,
      longitude: origin?.longitude ?? vm.region.longitude,
      latitudeDelta: 0.15,
      longitudeDelta: 0.15,
    };
    showRegion(next);
    vm.searchInRegion(next);
  };
  // Refresh a saved zone after edits. Do not retain a stale radius if the
  // contractor disables a zone on the service areas screen.
  useEffect(() => {
    if (!zoneId) return;
    if (!selectedArea) leaveCoverage();
    else if (
      vm.searchRadiusKm !== selectedArea.radiusKm ||
      vm.region.latitude !== selectedArea.centerLatitude ||
      vm.region.longitude !== selectedArea.centerLongitude
    )
      showArea(zone);
  }, [areas]);
  const applied = useRef(false);
  useEffect(() => {
    if (
      vm.regionResolved &&
      !vm.userLocation &&
      areas.length &&
      !applied.current &&
      !vm.hasPanned
    ) {
      applied.current = true;
      showArea(0);
    }
  }, [areas, vm.regionResolved, vm.userLocation]);
  useEffect(() => {
    if (vm.locationGranted && vm.userLocation) {
      setZoneId(null);
      showRegion(vm.region);
    }
  }, [vm.userLocation, vm.locationGranted, showRegion]);
  useEffect(() => {
    if (!list && current)
      carousel.current?.scrollToOffset({
        offset: active * width,
        animated: false,
      });
  }, [list, active, width, current?.id]);
  const select = (job: JobMapItem, zoom = false) => {
    firstFrame.current = false;
    setCollapsed(false);
    vm.handleJobSelect(job);
    if (Number.isFinite(job.latitude) && Number.isFinite(job.longitude)) {
      const prev = viewport ?? vm.region;
      showRegion({
        latitude: job.latitude,
        longitude: job.longitude,
        latitudeDelta: zoom
          ? Math.max(0.003, prev.latitudeDelta / 2)
          : prev.latitudeDelta,
        longitudeDelta: zoom
          ? Math.max(0.003, prev.longitudeDelta / 2)
          : prev.longitudeDelta,
      });
    }
  };
  const openJob = (job: JobMapItem, screen: 'JobDetails' | 'BidSubmission') => {
    vm.handleJobSelect(returnToDiscovery ? job : null);
    goToTab(navigation, 'JobsTab', {
      screen,
      params: {
        jobId: job.id,
        ...(returnToDiscovery ? { returnToDiscovery } : {}),
      },
    });
  };
  const card = (job: JobMapItem) => {
    const area = coverageFor(job, areas);
    return (
      <OpportunityCard
        job={job}
        distanceOrigin={source}
        coverage={area ? zoneName(area) : areas.length ? null : undefined}
        onDetails={() => openJob(job, 'JobDetails')}
        onBid={() => openJob(job, 'BidSubmission')}
        onShow={
          list && mapEnabled
            ? () => {
                select(job);
                setList(false);
              }
            : undefined
        }
      />
    );
  };
  const reset = () => {
    setFilters(defaults);
    vm.handleSearch('');
    vm.handleCategorySelect(null);
  };
  const busy = vm.loading;

  const hasResults = !!current && !blocked && !vm.errorMessage;
  const header = (
    <View
      testID={resultsReady ? 'discovery-results-ready' : undefined}
      accessibilityElementsHidden={vm.verificationRequired}
      importantForAccessibility={
        vm.verificationRequired ? 'no-hide-descendants' : 'auto'
      }
      style={[!showList && s.header, { paddingTop: 8 }]}
      pointerEvents='box-none'
    >
      <View style={s.search}>
        {onBackToList || navigation.canGoBack() ? (
          <Pressable
            style={s.icon}
            accessibilityRole='button'
            accessibilityLabel={onBackToList ? 'Back to list' : 'Go back'}
            onPress={onBackToList ?? (() => navigation.goBack())}
          >
            <Ionicons name='arrow-back' color={me.ink} size={22} />
          </Pressable>
        ) : (
          <View style={s.icon}>
            <Ionicons name='search' color={me.ink} size={21} />
          </View>
        )}
        <TextInput
          style={s.searchInput}
          value={vm.searchQuery}
          placeholder='Search jobs or trades'
          placeholderTextColor={me.ink2}
          onChangeText={(text) => {
            setCollapsed(false);
            vm.handleSearch(text);
          }}
          autoCorrect={false}
          returnKeyType='search'
          accessibilityLabel='Search jobs or trades'
        />
        {!!vm.searchQuery && (
          <Pressable
            accessibilityRole='button'
            accessibilityLabel='Clear search'
            style={s.icon}
            onPress={() => vm.handleSearch('')}
          >
            <Ionicons name='close-circle' size={20} color={me.ink2} />
          </Pressable>
        )}
        <Pressable
          accessibilityRole='button'
          accessibilityLabel='Open filters'
          disabled={!resultsReady}
          style={[s.icon, filterCount ? s.dark : { backgroundColor: me.bg2 }]}
          onPress={() => {
            Keyboard.dismiss();
            setCollapsed(false);
            vm.handleFilterPress();
            setFilterOpen(true);
          }}
        >
          <Ionicons
            name='options-outline'
            color={filterCount ? me.mint : me.ink}
            size={22}
          />
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps='handled'
        contentContainerStyle={s.chips}
      >
        {showList && (
          <Pressable
            style={s.chip}
            accessibilityRole='button'
            accessibilityLabel='Find jobs near my location'
            disabled={vm.locating}
            onPress={vm.centerOnUser}
          >
            {vm.locating ? (
              <ActivityIndicator color={me.brand} />
            ) : (
              <Ionicons name='navigate' size={16} color={me.brand} />
            )}
            <Text style={s.text}>Near me</Text>
          </Pressable>
        )}
        {CATEGORIES.map((cat) => {
          const picked = cat.id === vm.selectedCategory;
          return (
            <Pressable
              key={cat.name}
              style={[s.chip, picked && s.dark]}
              hitSlop={2}
              onPress={() => {
                setCollapsed(false);
                vm.handleCategorySelect(cat.id);
              }}
              accessibilityRole='button'
              accessibilityState={{ selected: picked }}
            >
              <Ionicons
                name={cat.icon}
                size={16}
                color={picked ? me.mint : me.brand}
              />
              <Text style={[s.text, picked && s.light]}>{cat.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
  if (blocked)
    return (
      <ScrollView
        contentContainerStyle={[
          s.center,
          { flexGrow: 1, justifyContent: 'center', backgroundColor: me.bg },
        ]}
      >
        <Ionicons name='shield-checkmark' size={50} color={me.brand} />
        <Text style={s.title}>Finish verification to start bidding</Text>
        <Text style={s.text}>
          Check your verification status to see what’s needed before you can
          view jobs and bid.
        </Text>
        <Pressable
          style={[s.action, s.dark]}
          accessibilityRole='button'
          accessibilityLabel='Continue verification'
          onPress={() =>
            goToTab(navigation, 'ProfileTab', { screen: 'VerificationStatus' })
          }
        >
          <Text style={[s.text, s.light]}>Continue verification</Text>
        </Pressable>
      </ScrollView>
    );
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle='dark-content' />
      {!showList ? (
        <View
          style={s.map}
          testID='map-stage'
          onLayout={(e) => setFrame(e.nativeEvent.layout)}
        >
          {vm.regionResolved && stagingStreets ? (
            <StagingStreetMap
              ref={streets}
              region={viewport ?? vm.region}
              base={vm.userLocation}
              gps={vm.locationGranted}
              zones={areas}
              selectedZone={zoneId}
              onReady={() => setTilesReady(true)}
              onMove={(next) => {
                firstFrame.current = false;
                setViewport(next);
                vm.handleRegionChange(next);
              }}
            >
              {(position, _bounds, size) => (
                <StagingJobPins
                  jobs={jobs}
                  activeIndex={active}
                  position={position}
                  frame={size}
                  onSelect={(index, cluster) => {
                    const job = jobs[index];
                    if (job) select(job, cluster);
                  }}
                />
              )}
            </StagingStreetMap>
          ) : vm.regionResolved ? (
            <MapView
              ref={map}
              style={StyleSheet.absoluteFill}
              provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
              initialRegion={viewport ?? vm.region}
              onMapLoaded={() => setTilesReady(true)}
              onMapReady={() => {
                if (Platform.OS !== 'android') setTilesReady(true);
              }}
              customMapStyle={daylightMap}
              userInterfaceStyle='light'
              showsPointsOfInterest={false}
              showsBuildings={false}
              showsUserLocation={vm.locationGranted}
              showsMyLocationButton={false}
              toolbarEnabled={false}
              moveOnMarkerPress={false}
              rotateEnabled={false}
              pitchEnabled={false}
              mapPadding={{
                top: 110,
                right: 0,
                bottom: 12,
                left: 0,
              }}
              onPanDrag={() => {
                firstFrame.current = false;
                cameraTarget.current = null;
                Keyboard.dismiss();
              }}
              onRegionChangeComplete={(next, details) => {
                setViewport(next);
                const target = cameraTarget.current;
                cameraTarget.current = null;
                if (
                  details?.isGesture === false ||
                  (!details?.isGesture &&
                    target &&
                    Math.abs(next.latitude - target.latitude) <
                      next.latitudeDelta * 0.03 &&
                    Math.abs(next.longitude - target.longitude) <
                      next.longitudeDelta * 0.03)
                )
                  return;
                vm.handleRegionChange(next);
              }}
              onPress={() => Keyboard.dismiss()}
            >
              {areas.map((a) => (
                <Circle
                  key={a.id}
                  center={{
                    latitude: a.centerLatitude,
                    longitude: a.centerLongitude,
                  }}
                  radius={a.radiusKm * 1000}
                  strokeWidth={a.id === zoneId ? 2.5 : 1.5}
                  strokeColor={a.id === zoneId ? me.brand2 : me.brand}
                  fillColor={
                    a.id === zoneId
                      ? 'rgba(24,151,108,0.12)'
                      : 'rgba(24,151,108,0.04)'
                  }
                />
              ))}
              {vm.userLocation && !vm.locationGranted && (
                <Marker
                  coordinate={vm.userLocation}
                  anchor={{ x: 0.5, y: 0 }}
                  accessibilityLabel='Saved base'
                >
                  <View collapsable={false} style={s.base}>
                    <Ionicons name='home' size={12} color={me.surface} />
                  </View>
                </Marker>
              )}
              {grouped.map((group) => {
                const job = group[0];
                if (!job) return null;
                const picked = current?.id === job.id;
                const cat =
                  CATEGORY_MARKERS[(job.category ?? 'general').toLowerCase()];
                const cost = budget(job);
                const display =
                  group.length > 1
                    ? group.length + ' jobs'
                    : cost > 0
                      ? '£' + Number(cost.toFixed(2)).toLocaleString('en-GB')
                      : picked
                        ? (job.category || 'General').replace(/_/g, ' ')
                        : null;
                return (
                  <Marker
                    key={
                      Platform.OS === 'android'
                        ? `${job.id}-${group.length}-${picked}-${urgent(job)}`
                        : job.id
                    }
                    style={
                      Platform.OS === 'android'
                        ? { width: pinSide, height: pinSide }
                        : undefined
                    }
                    coordinate={{
                      latitude: job.latitude,
                      longitude: job.longitude,
                    }}
                    anchor={{ x: 0.5, y: 1 }}
                    zIndex={picked ? 10 : 3}
                    accessibilityLabel={
                      group.length > 1
                        ? 'Explore ' + group.length + ' nearby jobs'
                        : 'Select ' + job.title
                    }
                    onPress={() => {
                      const members = jobs.filter((item) =>
                        group.includes(item)
                      );
                      const next = picked
                        ? (members[
                            (members.indexOf(job) + 1) % members.length
                          ] ?? job)
                        : job;
                      select(next, group.length > 1);
                    }}
                  >
                    {Platform.OS === 'android' ? (
                      <View
                        testID={'android-job-pin-' + job.id}
                        collapsable={false}
                        style={{
                          width: pinSide,
                          height: pinSide,
                          alignItems: 'center',
                        }}
                      >
                        <View
                          style={[
                            s.roundPin,
                            { width: pinSide - 6, height: pinSide - 6 },
                            picked && s.roundPicked,
                          ]}
                        >
                          {group.length > 1 ? (
                            <Text
                              allowFontScaling={false}
                              style={{
                                color: picked ? me.mint : me.forest,
                                fontSize: Math.min(13, pinSide * 0.31),
                                fontWeight: '800',
                              }}
                            >
                              {group.length > 99 ? '99+' : group.length}
                            </Text>
                          ) : (
                            <Ionicons
                              name={cat?.icon ?? 'construct'}
                              size={Math.floor(pinSide * 0.46)}
                              color={picked ? me.mint : me.brand}
                            />
                          )}
                        </View>
                        <View style={s.point} />
                        {urgent(job) && <View style={s.pinUrgency} />}
                      </View>
                    ) : (
                      <View style={s.pinWrap}>
                        <View style={[s.pin, picked && s.activePin]}>
                          <Ionicons
                            name={
                              group.length > 1
                                ? 'layers'
                                : (cat?.icon ?? 'construct')
                            }
                            size={17}
                            color={picked ? me.mint : me.brand}
                          />
                          {display && (
                            <Text
                              numberOfLines={1}
                              maxFontSizeMultiplier={1.35}
                              style={[
                                s.text,
                                { maxWidth: 104, textTransform: 'capitalize' },
                                picked && s.light,
                              ]}
                            >
                              {display}
                            </Text>
                          )}
                          {urgent(job) && (
                            <View
                              style={[
                                s.dot,
                                {
                                  backgroundColor: '#ef6949',
                                  width: 8,
                                  height: 8,
                                },
                              ]}
                            />
                          )}
                        </View>
                        <View style={s.point} />
                      </View>
                    )}
                  </Marker>
                );
              })}
            </MapView>
          ) : (
            <View style={s.status}>
              <ActivityIndicator color={me.brand} />
              <Text style={s.text}>Finding jobs near you…</Text>
            </View>
          )}
          {vm.regionResolved && !tilesReady && (
            <View
              style={[StyleSheet.absoluteFill, s.mapCover]}
              testID='map-loading'
            >
              <View style={s.mapSymbol}>
                <Ionicons name='map' size={27} color={me.mint} />
              </View>
              <Text style={s.text} accessibilityLiveRegion='polite'>
                {slowMap
                  ? 'Map is taking longer than usual'
                  : 'Loading the map…'}
              </Text>
              {slowMap && (
                <Pressable
                  onPress={() => setList(true)}
                  style={[s.action, s.dark]}
                  accessibilityRole='button'
                >
                  <Text style={[s.text, s.light]}>Browse jobs in list</Text>
                </Pressable>
              )}
            </View>
          )}
          {header}
          <View style={s.controls} pointerEvents='box-none'>
            {vm.hasPanned && !busy ? (
              <Pressable
                accessibilityLabel='Search this area'
                accessibilityRole='button'
                onPress={() => {
                  setZoneId(null);
                  setCollapsed(false);
                  vm.searchInRegion(viewport ?? vm.region);
                }}
                style={[
                  s.float,
                  s.dark,
                  { paddingHorizontal: 12, flexShrink: 1 },
                ]}
              >
                <Ionicons name='search' size={17} color={me.mint} />
                <Text style={[s.text, s.light]}>Search this area</Text>
              </Pressable>
            ) : areas.length ? (
              <Pressable
                accessibilityRole='button'
                accessibilityLabel={
                  zone >= 0
                    ? areas.length === 1
                      ? 'Leave coverage search'
                      : 'Next saved area'
                    : 'Show saved service area on map'
                }
                style={[s.float, { paddingHorizontal: 12, flexShrink: 1 }]}
                onPress={() =>
                  zone >= 0 && areas.length === 1
                    ? leaveCoverage()
                    : showArea((zone + 1) % areas.length)
                }
              >
                <Ionicons name='business-outline' size={17} color={me.brand} />
                <Text style={s.text}>
                  {zone < 0
                    ? 'My coverage'
                    : areas.length === 1
                      ? 'All nearby'
                      : 'Next area'}
                  {areas.length > 1 && zone >= 0
                    ? ' ' + (zone + 1) + '/' + areas.length
                    : ''}
                </Text>
              </Pressable>
            ) : (
              <View />
            )}
            <View style={s.row}>
              {!!jobs.length && (
                <Pressable
                  style={s.float}
                  accessibilityRole='button'
                  accessibilityLabel='Fit jobs on map'
                  onPress={fitResults}
                >
                  <Ionicons name='scan-outline' color={me.forest} size={21} />
                </Pressable>
              )}
              <Pressable
                style={s.float}
                accessibilityRole='button'
                accessibilityLabel='Center on my location'
                disabled={vm.locating}
                onPress={vm.centerOnUser}
              >
                {vm.locating ? (
                  <ActivityIndicator color={me.brand} />
                ) : (
                  <Ionicons name='locate' size={23} color={me.forest} />
                )}
              </Pressable>
            </View>
          </View>
        </View>
      ) : (
        header
      )}
      <View
        testID='results-tray'
        style={[
          s.tray,
          showList ? { flex: 1 } : { maxHeight: '55%', marginTop: -4 },
        ]}
      >
        {!mapEnabled && (
          <Text style={[s.caption, { paddingLeft: 18, paddingTop: 10 }]}>
            Map unavailable
          </Text>
        )}
        {!!vm.locationError && (
          <Text
            accessibilityRole='alert'
            style={[s.caption, { padding: 12, color: me.warnFg }]}
          >
            {vm.locationError}
          </Text>
        )}
        {selectedArea && (
          <View style={s.zoneBar}>
            <Ionicons name='radio-outline' size={19} color={me.brand2} />
            <Text
              style={[s.text, { color: me.brand2, flex: 1 }]}
              numberOfLines={2}
            >
              {zoneName(selectedArea)} · Within{' '}
              {formatMilesFromKm(selectedArea.radiusKm)}
            </Text>
            <Pressable
              style={s.icon}
              accessibilityRole='button'
              accessibilityLabel='Remove coverage limit'
              onPress={leaveCoverage}
            >
              <Ionicons name='close-circle' size={21} color={me.brand2} />
            </Pressable>
          </View>
        )}
        <View
          style={s.trayHead}
          {...(!showList && hasResults ? drag.panHandlers : {})}
        >
          {!showList && hasResults && (
            <View style={s.grip} pointerEvents='none' />
          )}
          <Pressable
            style={{ flex: 1, gap: 2, minHeight: 44, justifyContent: 'center' }}
            accessibilityLiveRegion='polite'
            disabled={!hasResults || showList}
            accessibilityRole={hasResults && !showList ? 'button' : undefined}
            accessibilityHint={
              hasResults && !showList
                ? 'Expand or collapse the job preview'
                : undefined
            }
            accessibilityState={
              hasResults && !showList ? { expanded: !collapsed } : undefined
            }
            onPress={() => setCollapsed(!collapsed)}
          >
            <Text style={s.title} testID='discover-heading'>
              {busy
                ? 'Searching…'
                : vm.errorMessage
                  ? 'Jobs unavailable'
                  : label + ' · ' + count + (count === 1 ? ' job' : ' jobs')}
            </Text>
            <Text style={s.caption}>
              {vm.regionResolved
                ? filters.order +
                  (selectedArea
                    ? ''
                    : ' · ' +
                      formatMilesFromKm(
                        vm.searchRadiusKm ?? DEFAULT_MATCH_RADIUS_KM
                      ) +
                      ' radius')
                : 'Finding your area…'}
              {filterCount ? ' · Filtered' : ''}
            </Text>
          </Pressable>
          {hasResults && !showList && (
            <Pressable
              style={s.icon}
              accessibilityRole='button'
              accessibilityLabel={collapsed ? 'Show job preview' : 'Expand map'}
              onPress={() => setCollapsed(!collapsed)}
            >
              <Ionicons
                name={collapsed ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={me.ink2}
              />
            </Pressable>
          )}
          {busy && vm.regionResolved && (showList || tilesReady) && (
            <ActivityIndicator color={me.brand} />
          )}
          {mapEnabled && (
            <Pressable
              accessibilityRole='button'
              style={s.action}
              accessibilityLabel={list ? 'Show job map' : 'Show job list'}
              onPress={() => {
                Keyboard.dismiss();
                setCollapsed(false);
                setList(!list);
              }}
            >
              <Ionicons
                name={list ? 'map-outline' : 'list'}
                color={me.forest}
                size={18}
              />
              <Text style={s.text}>{list ? 'Map' : 'List'}</Text>
            </Pressable>
          )}
        </View>
        {hasResults && collapsed && !showList ? null : hasResults ? (
          showList ? (
            <FlatList
              key='list'
              testID='discover-list'
              data={jobs}
              extraData={source + zoneId + areas.length}
              keyboardShouldPersistTaps='handled'
              keyExtractor={(j) => j.id}
              renderItem={({ item }) => (
                <View style={{ paddingBottom: 16 }}>{card(item)}</View>
              )}
            />
          ) : (
            <ScrollView bounces={false} keyboardShouldPersistTaps='handled'>
              <FlatList
                extraData={source + zoneId + areas.length}
                key={'cards-' + width}
                ref={carousel}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                data={jobs}
                initialScrollIndex={active}
                keyExtractor={(j) => j.id}
                getItemLayout={(_, i) => ({
                  length: width,
                  offset: i * width,
                  index: i,
                })}
                onScrollToIndexFailed={({ index }) =>
                  carousel.current?.scrollToOffset({
                    offset: index * width,
                    animated: false,
                  })
                }
                onMomentumScrollEnd={(e) => {
                  const next =
                    jobs[Math.round(e.nativeEvent.contentOffset.x / width)];
                  if (next && next.id !== current.id) select(next);
                }}
                renderItem={({ item }) => (
                  <View style={{ width }}>{card(item)}</View>
                )}
              />
              {jobs.length > 1 && (
                <View
                  testID='carousel-dots'
                  style={s.dots}
                  accessibilityLabel={
                    'Job ' + (active + 1) + ' of ' + jobs.length
                  }
                >
                  {jobs.length > 10 ? (
                    <Text style={s.caption}>
                      {active + 1} of {jobs.length}
                    </Text>
                  ) : (
                    jobs.map((j, i) => (
                      <View
                        key={j.id}
                        style={[
                          s.dot,
                          i === active && {
                            width: 20,
                            backgroundColor: me.brand,
                          },
                        ]}
                      />
                    ))
                  )}
                </View>
              )}
            </ScrollView>
          )
        ) : !busy ? (
          <ScrollView contentContainerStyle={s.center}>
            {vm.errorMessage ? (
              <>
                <Text style={s.text}>{vm.errorMessage}</Text>
                <Pressable
                  accessibilityLabel='Retry loading jobs'
                  accessibilityRole='button'
                  style={[s.action, s.dark]}
                  onPress={vm.refreshJobs}
                >
                  <Text style={[s.text, s.light]}>Try again</Text>
                </Pressable>
              </>
            ) : (
              <View testID='map-empty-card' style={{ gap: 10 }}>
                <Text style={s.title}>
                  {vm.searchQuery || filterCount
                    ? 'No matching jobs'
                    : 'No jobs in this area'}
                </Text>
                <Text style={s.caption}>
                  {vm.searchQuery || filterCount
                    ? 'Try a different search or reset your filters.'
                    : 'No matches within ~' +
                      formatMilesFromKm(
                        vm.searchRadiusKm ?? DEFAULT_MATCH_RADIUS_KM
                      ) +
                      '. ' +
                      (vm.selectedCategory
                        ? 'Clear the trade filter or move the map.'
                        : showList
                          ? 'Try again later.'
                          : 'Move the map to search another area.')}
                </Text>
                <View style={[s.row, { flexWrap: 'wrap' }]}>
                  {(!!vm.selectedCategory ||
                    !!filterCount ||
                    !!vm.searchQuery) && (
                    <Pressable
                      accessibilityLabel='Clear category filter'
                      accessibilityRole='button'
                      style={[s.action, s.dark]}
                      onPress={reset}
                    >
                      <Text style={[s.text, s.light]}>Clear filters</Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityLabel='Search this area again'
                    accessibilityRole='button'
                    style={s.action}
                    onPress={vm.refreshJobs}
                  >
                    <Text style={s.text}>Search again</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </ScrollView>
        ) : null}
      </View>
      {filterOpen && resultsReady && (
        <DiscoveryFilters
          query={vm.searchQuery}
          category={vm.selectedCategory}
          jobs={availableJobs}
          value={filters}
          onApply={(query, category, filters) => {
            setFilters(filters);
            vm.handleSearch(query);
            vm.handleCategorySelect(category);
            setCollapsed(false);
            setFilterOpen(false);
            carousel.current?.scrollToOffset({ offset: 0, animated: false });
          }}
          onClose={() => setFilterOpen(false)}
        />
      )}
    </View>
  );
}
