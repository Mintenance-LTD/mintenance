import React, { useCallback, useState } from 'react';
import {
  AppState,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import MapView, { Marker } from 'react-native-maps';
import type { HomeJourney } from '@mintenance/api-contracts';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import { shouldRenderNativeMap } from '../../../utils/mapAvailability';
import {
  StagingStreetMap,
  stagingStreets,
} from '../../../components/map/StagingStreetMap';
import { me } from '../../../design-system/mint-editorial';
import { styles } from '../homeownerDashboardStyles';

function useJourney() {
  // Coordinates stay in the visible screen only, never the persisted jobs cache.
  const [journey, setJourney] = useState<HomeJourney | null>(null);
  useFocusEffect(
    useCallback(() => {
      let controller: AbortController | undefined;
      let next: ReturnType<typeof setTimeout>;
      let expiry: ReturnType<typeof setTimeout>;
      const clear = () => {
        controller?.abort();
        clearTimeout(next);
        clearTimeout(expiry);
        setJourney(null);
      };
      async function refresh() {
        controller = new AbortController();
        const { signal } = controller;
        let delay = 30_000;
        try {
          const { journey: current } = await mobileApiClient.get<{
            journey: HomeJourney | null;
          }>('/api/jobs/travel', {
            signal,
            timeout: 10_000,
            retries: 0,
            cache: 'no-store',
          });
          if (signal.aborted) return;
          clearTimeout(expiry);
          if (current) delay = 15_000;
          if (current?.position) {
            const statusOnly = { ...current, position: null };
            const remaining = current.position.expiresAt - Date.now();
            if (remaining > 0) {
              expiry = setTimeout(
                () => setJourney(statusOnly),
                Math.min(remaining, 90_000)
              );
              setJourney(current);
            } else setJourney(statusOnly);
          } else setJourney(current ?? null);
        } catch {
          if (!signal.aborted) {
            clearTimeout(expiry);
            setJourney(null);
          }
        } finally {
          if (!signal.aborted) next = setTimeout(refresh, delay);
        }
      }
      const change = (state: string) => {
        clear();
        if (state === 'active') void refresh();
      };
      const subscription = AppState.addEventListener('change', change);
      change(AppState.currentState ?? 'active');
      return () => {
        subscription.remove();
        clear();
      };
    }, [])
  );
  return journey;
}

function JourneyMap({
  position,
}: {
  position: NonNullable<HomeJourney['position']>;
}) {
  const { contractor, destination } = position;
  const region = {
    latitude: (contractor.latitude + destination.latitude) / 2,
    longitude: (contractor.longitude + destination.longitude) / 2,
    latitudeDelta: Math.min(
      180,
      Math.max(
        Math.abs(contractor.latitude - destination.latitude) * 2.6,
        0.006
      )
    ),
    longitudeDelta: Math.min(
      360,
      Math.max(
        Math.abs(contractor.longitude - destination.longitude) * 2.6,
        0.006
      )
    ),
  };
  return (
    <View
      pointerEvents='none'
      style={s.map}
      testID='journey-map'
      accessibilityElementsHidden
      importantForAccessibility='no-hide-descendants'
    >
      {stagingStreets ? (
        <StagingStreetMap
          region={region}
          destination={destination}
          base={contractor}
          gps
        />
      ) : (
        <MapView
          style={StyleSheet.absoluteFill}
          region={region}
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          showsPointsOfInterest={false}
        >
          <Marker coordinate={destination} title='Job' pinColor={me.brand} />
          <Marker
            coordinate={contractor}
            title='Contractor'
            pinColor='#C95B12'
          />
        </MapView>
      )}
    </View>
  );
}

type Props = React.PropsWithChildren<{
  greeting: string;
  compact: boolean;
  onOpen: (jobId: string) => void;
}>;

export function HomeJourneyCard({
  greeting,
  compact,
  onOpen,
  children,
}: Props) {
  const journey = useJourney();
  if (!journey) return <>{children}</>;
  const { position, title, jobId } = journey;
  const minutes = position?.etaMinutes;
  const eta = minutes
    ? 'About ' + minutes + (minutes === 1 ? ' minute away' : ' minutes away')
    : null;
  const map = position && (stagingStreets || shouldRenderNativeMap());
  return (
    <TouchableOpacity
      style={[s.trip, compact && s.compact]}
      accessibilityRole='button'
      accessibilityLiveRegion='polite'
      accessibilityLabel={['Contractor on the way', title, eta, 'View job']
        .filter(Boolean)
        .join('. ')}
      onPress={() => onOpen(jobId)}
    >
      <View style={s.text}>
        <Text style={styles.greetingCaption}>{greeting}</Text>
        <Text
          testID='dashboard-heading'
          accessibilityRole='header'
          style={[styles.greetingTitle, s.heading]}
        >
          Contractor on the way
        </Text>
        <Text style={styles.greetingSubtitle} numberOfLines={2}>
          {title}
        </Text>
        <Text style={s.action}>
          {eta ?? (position ? 'View location' : 'View job')} ›
        </Text>
      </View>
      {map && position && <JourneyMap position={position} />}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  trip: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  compact: { flexDirection: 'column', alignItems: 'stretch' },
  text: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  heading: { fontSize: 22, lineHeight: 25, letterSpacing: -0.5 },
  action: { fontSize: 14, fontWeight: '700', color: me.mint, marginTop: 8 },
  map: {
    minWidth: '40%',
    height: 148,
    overflow: 'hidden',
    borderRadius: 16,
    backgroundColor: me.bg2,
  },
});
