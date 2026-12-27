/**
 * NextUpCard — dark "what's next on your schedule" surface for the
 * contractor dashboard. Mint Editorial styling from
 * contractor-mobile-audit.html screen 01.
 *
 * Shows the imminent assigned job with a three-button row:
 *   - I'm on my way → POST /api/contractor/trips (starts the live
 *     location share + notifies the homeowner via the en-route push).
 *   - Chat → navigate to the job's messaging thread.
 *   - Call → only when a homeowner phone number is available.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { me } from '../../../design-system/mint-editorial';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import { logger } from '../../../utils/logger';
import { useAuth } from '../../../contexts/AuthContext';
import {
  acquireJobTrackingService,
  releaseJobTrackingService,
} from '../../../services/JobContextLocationService';
import { styles } from './NextUpCard.styles';

interface NextAppointment {
  jobId: string;
  type: string;
  client: string;
  location?: string;
  time: string;
  clientPhone?: string;
  budget?: number;
}

interface Props {
  next: NextAppointment | null | undefined;
  onOpenJob: (jobId: string) => void;
  onMessage?: (jobId: string) => void;
}

const formatBudget = (n?: number): string | null => {
  if (!n || n <= 0) return null;
  return `£${n.toLocaleString('en-GB', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
};

export const NextUpCard: React.FC<Props> = ({ next, onOpenJob, onMessage }) => {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [tripStarted, setTripStarted] = useState(false);
  // 2026-05-27 audit-69 P1: tracks the (contractor, job) ref this card
  // holds via acquireJobTrackingService so we can release on unmount.
  // Without this the card spawned `new JobContextLocationService()` —
  // a fresh instance outside the shared registry — and Job Detail's
  // Stop / Arrived controls would operate on a different singleton
  // while the dashboard-started watcher kept running invisibly.
  const heldRef = useRef<{ contractorId: string; jobId: string } | null>(null);

  const tripMutation = useMutation({
    mutationFn: async (jobId: string) => {
      // 2026-05-24 audit-32 P2: previously this only POSTed the trip
      // and notified the homeowner — no GPS tracking actually started.
      // A contractor without pre-granted location permission could tell
      // the app they were on the way and the homeowner would get the
      // "on the way" push, but no live location was ever shared.
      // Now: capture the trip response (it carries destination_lat/lng
      // which we need for ETA) and immediately kick off
      // JobContextLocationService.startJobTracking. The service
      // requests foreground permission if not already granted, takes
      // the first GPS fix, and starts the watchPositionAsync stream
      // that writes contractor_locations rows with valid coords.
      const resp = await mobileApiClient.post<{
        trip?: {
          id: string;
          destination_lat: number | null;
          destination_lng: number | null;
        };
      }>(
        '/api/contractor/trips',
        {
          jobId,
          tripType: 'job_visit',
        },
        { expectedUserId: user?.id }
      );
      return { jobId, trip: resp.trip };
    },
    onSuccess: async ({ jobId, trip }) => {
      setTripStarted(true);
      qc.invalidateQueries({ queryKey: ['contractorStats'] });

      // Start GPS tracking — but only if we have destination coords
      // and a contractor user id. Tracking degrades to "no live ETA"
      // when coords are missing; the homeowner notification still
      // fires either way.
      const destLat = trip?.destination_lat;
      const destLng = trip?.destination_lng;
      if (
        user?.id &&
        typeof destLat === 'number' &&
        typeof destLng === 'number'
      ) {
        try {
          // 2026-05-27 audit-69 P1: acquire from the shared (contractor,
          // job) registry singleton instead of constructing a fresh
          // service. Job Detail's Stop/Arrived buttons now operate on
          // the same instance. If a watcher is already running (e.g.
          // auto-start beat us), skip the second startJobTracking and
          // just hold our reference.
          const service = acquireJobTrackingService(user.id, jobId);
          heldRef.current = { contractorId: user.id, jobId };
          const status = service.getTrackingStatus();
          if (!status.isTracking) {
            await service.startJobTracking(
              user.id,
              jobId,
              null,
              {
                latitude: destLat,
                longitude: destLng,
              },
              undefined,
              { skipShareNotify: true }
            );
          }
        } catch (err) {
          // Permission denial or initial-fix failure shouldn't roll
          // back the trip — the contractor has already told the
          // homeowner they're on the way. Release our ref so we
          // don't leak it.
          logger.warn('Could not start GPS tracking after trip start', { err });
          if (heldRef.current) {
            const { contractorId, jobId: heldJobId } = heldRef.current;
            heldRef.current = null;
            void releaseJobTrackingService(contractorId, heldJobId);
          }
        }
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Trip start failed.';
      logger.warn('Trip start failed from NextUpCard', { error: msg });
      // 409 means "you already have an active trip" — treat as success
      // from the UX side so the button doesn't look broken.
      if (msg.toLowerCase().includes('already have an active trip')) {
        setTripStarted(true);
        return;
      }
      Alert.alert(`Couldn’t start the trip`, msg);
    },
  });

  // 2026-05-27 audit-69 P1: release the registry reference on unmount.
  // Other consumers (auto-start hook, useJobTravelTracking) keep their
  // own refs so tracking keeps running while they hold them; only when
  // refcount hits 0 does the service tear down.
  useEffect(() => {
    return () => {
      if (heldRef.current) {
        const { contractorId, jobId } = heldRef.current;
        heldRef.current = null;
        void releaseJobTrackingService(contractorId, jobId);
      }
    };
  }, []);

  const handleCall = useCallback(() => {
    if (!next) return;
    if (next.clientPhone) {
      Linking.openURL(`tel:${next.clientPhone}`).catch(() => {
        Alert.alert('Phone unavailable', `Couldn’t open the dialler.`);
      });
    }
  }, [next]);

  if (!next) return null;

  return (
    <View style={styles.card}>
      <View style={styles.glow} pointerEvents='none' />
      <View style={styles.inner}>
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => onOpenJob(next.jobId)}
          accessibilityRole='button'
          accessibilityLabel={`Open ${next.type} for ${next.client} at ${next.time}`}
        >
          <View style={styles.eyebrowRow}>
            <View style={styles.pulse} />
            <Text style={styles.eyebrow}>Next up · {next.time}</Text>
          </View>
          <Text style={styles.title} numberOfLines={2}>
            {next.type} · {next.client}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {[next.location, formatBudget(next.budget)]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </TouchableOpacity>
        <Text style={styles.subtitle}>
          {tripStarted
            ? 'Open the job to manage location sharing or mark your arrival.'
            : 'Starting a trip shares your live location with the homeowner while tracking is active.'}
        </Text>
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              (tripStarted || tripMutation.isPending) && styles.primaryBtnDone,
            ]}
            disabled={tripStarted || tripMutation.isPending}
            onPress={() => {
              if (!tripStarted) tripMutation.mutate(next.jobId);
            }}
            accessibilityRole='button'
            accessibilityLabel={
              tripStarted ? 'On the way' : 'Start trip and share location'
            }
            accessibilityState={{
              busy: tripMutation.isPending,
              disabled: tripStarted || tripMutation.isPending,
            }}
          >
            {tripMutation.isPending ? (
              <ActivityIndicator color={me.onBrand} size='small' />
            ) : (
              <Text style={styles.primaryBtnText}>
                {tripStarted ? 'On the way' : 'Start trip and share location'}
              </Text>
            )}
          </TouchableOpacity>
          {onMessage && (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => {
                onMessage(next.jobId);
              }}
              accessibilityRole='button'
              accessibilityLabel='Message homeowner'
            >
              <Ionicons
                name='chatbubble-outline'
                size={20}
                color={me.onBrand}
              />
            </TouchableOpacity>
          )}
          {!!next.clientPhone?.trim() && (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => {
                handleCall();
              }}
              accessibilityRole='button'
              accessibilityLabel='Call homeowner'
            >
              <Ionicons name='call-outline' size={20} color={me.onBrand} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

export default NextUpCard;
