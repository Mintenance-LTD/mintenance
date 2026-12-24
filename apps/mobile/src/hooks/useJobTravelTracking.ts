/**
 * useJobTravelTracking Hook
 *
 * React hook for managing job/meeting travel tracking.
 * Provides easy-to-use interface for contractors to start/stop tracking
 * and homeowners to view contractor location in real-time.
 *
 * @filesize Target: <200 lines
 * @compliance Single Responsibility - Travel tracking hook only
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Alert, AppState } from 'react-native';
import {
  JobContextLocationService,
  acquireJobTrackingService,
  releaseJobTrackingService,
} from '../services/JobContextLocationService';
import { MeetingService } from '../services/MeetingService';
import { supabase } from '../config/supabase';
import { mobileApiClient } from '../utils/mobileApiClient';
import { logger } from '../utils/logger';
import { useAuth } from '../contexts/AuthContext';
import { useContractorTravelRealtime } from './useContractorTravelRealtime';
import type {
  TravelLocation,
  UseJobTravelTrackingOptions,
  UseJobTravelTrackingReturn,
} from './useJobTravelTracking.types';

// Mirror of HomeownerLocationRequest's ARRIVED_CONTEXTS — the DB
// `context` values that mean the contractor is on site (markArrived
// writes 'on_job'). Used to restore the arrived state on remount.
const ARRIVED_CONTEXTS = new Set(['on_job', 'arrived', 'on_site']);

export function useJobTravelTracking({
  meetingId,
  jobId,
  destination,
  onLocationUpdate,
  onArrival,
  isVisible = true,
}: UseJobTravelTrackingOptions): UseJobTravelTrackingReturn {
  const { user } = useAuth();
  const [isTracking, setIsTracking] = useState(false);
  const [hasArrived, setHasArrived] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<TravelLocation | null>(
    null
  );
  const [eta, setEta] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startingRef = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const locationServiceRef = useRef<JobContextLocationService | null>(null);
  const subscriptionRef = useRef<{ unsubscribe: () => void } | null>(null);

  /**
   * Start tracking contractor travel
   */
  const startTracking = useCallback(
    async (opts: { createTrip?: boolean } = {}) => {
      if (!user || user.role !== 'contractor') {
        setError('Only contractors can start travel tracking');
        return;
      }

      if (!isVisible || startingRef.current || locationServiceRef.current)
        return;
      startingRef.current = true;
      const controller = new AbortController();
      pending.current = controller;
      const onStopped = () => {
        if (pending.current !== controller || controller.signal.aborted) return;
        pending.current = null;
        if (jobId && !meetingId) void releaseJobTrackingService(user.id, jobId);
        subscriptionRef.current?.unsubscribe();
        subscriptionRef.current = null;
        locationServiceRef.current = null;
        setIsTracking(false);
        setCurrentLocation(null);
        setEta(null);
        setError(
          'Location sharing has stopped. Check your trip, permissions and connection before restarting.'
        );
      };
      const lifecycle = { signal: controller.signal, onStopped };
      try {
        setError(null);
        setHasArrived(false);
        setIsTracking(true);

        const handleLocationUpdate = (locationUpdate: {
          latitude: number;
          longitude: number;
          eta: number;
        }) => {
          if (controller.signal.aborted) return;
          const travelLocation: TravelLocation = {
            latitude: locationUpdate.latitude,
            longitude: locationUpdate.longitude,
            eta: locationUpdate.eta,
            timestamp: new Date().toISOString(),
          };

          setCurrentLocation(travelLocation);
          setEta(locationUpdate.eta);

          if (onLocationUpdate) {
            onLocationUpdate(travelLocation);
          }
        };

        let locationService: JobContextLocationService;
        if (meetingId) {
          // Meeting-based tracking: resolve the meeting destination server-side.
          locationService = await MeetingService.startTravelTracking(
            meetingId,
            user.id,
            handleLocationUpdate,
            lifecycle
          );
        } else if (jobId) {
          // Job-detail tracking: use the job's own destination coordinates.
          if (
            !Number.isFinite(destination.latitude) ||
            !Number.isFinite(destination.longitude)
          ) {
            throw new Error('Job location is not available for tracking');
          }

          // Permission to use GPS is not consent to start a journey.
          // Only an explicit tap creates a trip; screen mounts may resume
          // an existing trip for this exact job, never silently create one.
          if (opts.createTrip) {
            await mobileApiClient.post(
              '/api/contractor/trips',
              { jobId },
              { expectedUserId: user.id }
            );
          } else {
            const response = await mobileApiClient.get<{
              trips?: { job_id: string; status: string; started_at?: string }[];
            }>(`/api/contractor/trips?status=en_route&jobId=${jobId}`);
            if (
              !response.trips?.some(
                (trip) =>
                  trip.job_id === jobId &&
                  trip.status === 'en_route' &&
                  Date.now() - new Date(trip.started_at ?? '').getTime() <=
                    24 * 60 * 60 * 1000
              )
            ) {
              setIsTracking(false);
              return;
            }
          }

          if (controller.signal.aborted) return;
          locationService = acquireJobTrackingService(user.id, jobId);
          locationServiceRef.current = locationService;
          const status = locationService.getTrackingStatus();
          if (!status.isTracking) {
            await locationService.startJobTracking(
              user.id,
              jobId,
              null,
              destination,
              async (location, eta) => {
                handleLocationUpdate({
                  latitude: location.coords.latitude,
                  longitude: location.coords.longitude,
                  eta,
                });
              },
              { skipShareNotify: true, ...lifecycle }
            );
          }
        } else {
          throw new Error('A job or meeting is required to start tracking');
        }

        if (controller.signal.aborted) {
          if (meetingId) await locationService.stopJobTracking();
          return;
        }
        locationServiceRef.current = locationService;
        setIsTracking(true);

        // Subscribe to real-time updates
        if (meetingId) {
          const channel = MeetingService.subscribeToContractorTravelLocation(
            meetingId,
            user.id,
            (data) => {
              const travelLocation: TravelLocation = {
                latitude: data.location.latitude,
                longitude: data.location.longitude,
                eta: data.eta,
                timestamp: data.location.timestamp,
              };

              setCurrentLocation(travelLocation);
              setEta(data.eta);

              if (onLocationUpdate) {
                onLocationUpdate(travelLocation);
              }
            }
          );
          subscriptionRef.current = {
            unsubscribe: () => {
              channel.unsubscribe();
            },
          };
        }

        logger.info('Started travel tracking', {
          meetingId,
          contractorId: user.id,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        pending.current = null;
        if (jobId && !meetingId && locationServiceRef.current) {
          await releaseJobTrackingService(user.id, jobId).catch(
            () => undefined
          );
          locationServiceRef.current = null;
        }
        const errorMessage =
          err instanceof Error ? err.message : 'Failed to start tracking';
        setError(errorMessage);
        setIsTracking(false);
        // Explicit departure failures are actionable; background resume
        // failures stay inline so they cannot trap users behind repeated alerts.
        if (opts.createTrip) {
          // Explicit "I'm on my way" tap — the user is waiting on this, so
          // surface it loudly (modal + error-level capture).
          Alert.alert('Error', errorMessage);
          logger.error('Error starting travel tracking', err);
        } else {
          // 2026-06-11: silent auto-start. A GPS-unavailable failure here
          // is an expected, recoverable condition (indoors, permission
          // off, emulator) that re-runs on every assigned-job mount.
          // Logging it at error level red-boxed the screen in dev (a
          // LogBox console-error overlay) and would spam Sentry in prod.
          // Downgrade to warn — same intent as the Alert gating above.
          logger.warn('Silent travel-tracking auto-start failed (will retry)', {
            error: errorMessage,
          });
        }
      } finally {
        startingRef.current = false;
      }
    },
    [destination, jobId, meetingId, user, onLocationUpdate, isVisible]
  );

  /** Explicit stop cancels the journey; unmount only releases this consumer. */
  const stopTracking = useCallback(
    async (cancelTrip = true) => {
      const service = locationServiceRef.current;
      locationServiceRef.current = null;
      setIsTracking(false);
      setCurrentLocation(null);
      setEta(null);
      subscriptionRef.current?.unsubscribe();
      subscriptionRef.current = null;
      const controller = pending.current;
      pending.current = null;
      controller?.abort();
      try {
        if (service && jobId && !meetingId && user?.id) {
          try {
            if (cancelTrip) await service.stopJobTracking();
          } finally {
            await releaseJobTrackingService(user.id, jobId);
          }
          if (cancelTrip) {
            const { trips } = await mobileApiClient.get<{
              trips?: { id: string; job_id: string }[];
            }>(
              '/api/contractor/trips?status=en_route&jobId=' +
                encodeURIComponent(jobId)
            );
            for (const trip of trips ?? [])
              if (trip.id && trip.job_id === jobId)
                await mobileApiClient.patch(
                  '/api/contractor/trips/' + trip.id,
                  { status: 'cancelled' }
                );
          }
        } else if (service) await service.stopJobTracking();
        setError(null);
        logger.info('Stopped travel tracking', { meetingId, jobId });
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : 'Failed to stop tracking';
        setError(errorMessage);
        logger.error('Error stopping travel tracking', err);
      }
    },
    [jobId, meetingId, user?.id]
  );

  /**
   * Mark contractor as arrived
   */
  const markArrived = useCallback(async () => {
    if (!user || user.role !== 'contractor') {
      setError('Only contractors can mark arrival');
      return;
    }

    if (!locationServiceRef.current) {
      setError('Tracking not started');
      return;
    }

    try {
      if (meetingId) {
        await MeetingService.markArrived(
          meetingId,
          user.id,
          locationServiceRef.current
        );
      } else if (jobId) {
        await locationServiceRef.current.markArrived(jobId, null);
      } else {
        throw new Error('A job or meeting is required to mark arrival');
      }

      // Terminal arrived state for this job session. Set BEFORE
      // stopTracking so that when stopTracking flips isTracking=false
      // (which re-runs the auto-start effect) the `hasArrived` guard is
      // already true and tracking can't bounce back to en-route.
      setHasArrived(true);

      // Stop tracking (service-side markArrived already preserved the
      // is_active=true row via arrivalCommitted, so the homeowner keeps
      // seeing the on-site card).
      await stopTracking(false);

      if (onArrival) {
        onArrival();
      }

      Alert.alert('Success', 'You have been marked as arrived');
      logger.info('Contractor marked as arrived', {
        meetingId,
        contractorId: user.id,
      });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Failed to mark arrival';
      setError(errorMessage);
      Alert.alert('Error', errorMessage);
      logger.error('Error marking arrival', err);
    }
  }, [jobId, meetingId, user, stopTracking, onArrival]);

  // Job-detail-path Realtime subscription (audit-69 P1 + audit-76
  // AppState gating) lives in useContractorTravelRealtime. Memoise the
  // state-apply callback so the subscription only churns when its own
  // inputs change (matching the prior inline effect's deps).
  const applyRealtimeLocation = useCallback(
    (loc: TravelLocation) => {
      setCurrentLocation(loc);
      setEta(loc.eta);
      if (onLocationUpdate) {
        onLocationUpdate(loc);
      }
    },
    [onLocationUpdate]
  );

  useContractorTravelRealtime({
    jobId,
    meetingId,
    onLocation: applyRealtimeLocation,
  });

  // Location is shared only while the contractor can see and use Stop.
  useEffect(() => {
    if (!isVisible) void stopTracking(false);
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && (pending.current || locationServiceRef.current))
        void stopTracking(false);
    });
    return () => listener.remove();
  }, [isVisible, stopTracking]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      const controller = pending.current;
      pending.current = null;
      controller?.abort();
      if (subscriptionRef.current) {
        subscriptionRef.current.unsubscribe();
      }
      if (locationServiceRef.current) {
        if (jobId && !meetingId && user?.id) {
          releaseJobTrackingService(user.id, jobId).catch((err) => {
            logger.error('Error releasing location service', err);
          });
        } else {
          locationServiceRef.current.stopJobTracking().catch((err) => {
            logger.error('Error cleaning up location service', err);
          });
        }
      }
      locationServiceRef.current = null;
      subscriptionRef.current = null;
    };
  }, [jobId, meetingId, user?.id]);

  // A restored arrival is display state only.
  useEffect(() => {
    let cancelled = false;
    if (meetingId || !jobId || !user || user.role !== 'contractor') {
      return;
    }
    void (async () => {
      try {
        const { data } = await supabase
          .from('contractor_locations')
          .select('context')
          .eq('contractor_id', user.id)
          .eq('job_id', jobId)
          .eq('is_active', true)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (cancelled) return;
        const ctx = (data as { context?: string | null } | null)?.context ?? '';
        if (ARRIVED_CONTEXTS.has(ctx)) {
          setHasArrived(true);
        }
      } catch (err) {
        logger.warn('useJobTravelTracking: arrived-state restore failed', {
          jobId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId, meetingId, user]);

  return {
    isTracking,
    hasArrived,
    currentLocation,
    eta,
    startTracking,
    stopTracking,
    markArrived,
    error,
  };
}
