'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, AlertCircle, Loader2, X } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { fetchWithCsrf } from '@/lib/csrf-client';

interface LocationSharingProps {
  jobId: string;
  contractorId: string;
}

export function LocationSharing({ jobId, contractorId }: LocationSharingProps) {
  const [isSharing, setIsSharing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const checkSharingStatus = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/contractors/${contractorId}/location?job_id=${jobId}&optional=1`
      );
      if (response.ok) {
        const data = await response.json();
        setIsSharing(!!data.location?.is_sharing_location);
      }
    } catch {
      // Ignore errors - location might not be set up yet
    }
  }, [jobId, contractorId]);

  useEffect(() => {
    // Check current sharing status
    checkSharingStatus();

    return () => {
      // Cleanup: stop watching location when component unmounts
      // Using a ref avoids the stale closure issue with useState
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [checkSharingStatus]);

  const startLocationSharing = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser');
      return;
    }

    setIsLoading(true);
    setError(null);

    // Request permission and start watching
    const watchIdValue = navigator.geolocation.watchPosition(
      async (position) => {
        try {
          const response = await fetchWithCsrf(
            `/api/contractors/${contractorId}/location`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy: position.coords.accuracy,
                altitude: position.coords.altitude || undefined,
                heading: position.coords.heading || undefined,
                speed: position.coords.speed || undefined,
                job_id: jobId,
                // 2026-05-23 audit: send a default context so the
                // homeowner travel-tracking pill shows "On the way"
                // instead of falling back to the client default.
                // The homeowner can derive ETA from coordinates if
                // we don't supply one — leaving eta_minutes unset
                // until we wire a per-ping Google Directions call
                // (mobile parity follow-up).
                context: 'traveling',
              }),
            }
          );

          if (!response.ok) {
            throw new Error('Failed to update location');
          }

          setIsSharing(true);
          setIsLoading(false);
        } catch (err) {
          setError(
            err instanceof Error ? err.message : 'Failed to share location'
          );
          setIsLoading(false);
        }
      },
      (err) => {
        setError(`Location error: ${err.message}`);
        setIsLoading(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );

    watchIdRef.current = watchIdValue;
  };

  const stopLocationSharing = async () => {
    setIsLoading(true);
    try {
      const response = await fetchWithCsrf(
        `/api/jobs/${jobId}/enable-location-sharing`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ enabled: false }),
        }
      );

      if (!response.ok) {
        throw new Error('Failed to disable location sharing');
      }

      // Stop watching location
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      setIsSharing(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to stop location sharing'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const toggleLocationSharing = async () => {
    if (isSharing) {
      await stopLocationSharing();
    } else {
      // This explicit departure uses the same funded-trip gate as mobile.
      setIsLoading(true);
      try {
        const response = await fetchWithCsrf('/api/contractor/trips', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ jobId }),
        });

        if (!response.ok) {
          const body = await response.json();
          throw new Error(
            body.error?.message ||
              'Unable to start the journey. Check that payment is confirmed.'
          );
        }

        startLocationSharing();
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to enable location sharing'
        );
        setIsLoading(false);
      }
    }
  };

  return (
    <section className='card card-pad'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h3 className='t-h4'>Live location</h3>
        <span
          role='status'
          className={isSharing ? 'badge badge-ok' : 'badge badge-mute'}
        >
          {isSharing ? 'Sharing' : 'Off'}
        </span>
      </div>
      <p className='t-body my-3'>
        {isSharing
          ? 'Your homeowner can see your position on the map. Stop sharing at any time.'
          : 'Optional. Share your position with the homeowner as you travel. You can stop sharing here.'}
      </p>
      {error && (
        <Alert variant='destructive' className='mb-4'>
          <AlertCircle className='h-5 w-5' />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <button
        type='button'
        onClick={toggleLocationSharing}
        disabled={isLoading}
        className={
          'flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 font-semibold disabled:opacity-60 ' +
          (isSharing
            ? 'border-red-200 bg-red-50 text-red-800'
            : 'border-[#abcbbf] text-[#185543]')
        }
      >
        {isLoading ? (
          <Loader2 className='h-5 w-5 animate-spin' />
        ) : isSharing ? (
          <X size={18} />
        ) : (
          <MapPin size={18} />
        )}
        {isLoading
          ? isSharing
            ? 'Stopping…'
            : 'Starting…'
          : isSharing
            ? 'Stop sharing location'
            : 'Share live location'}
      </button>
    </section>
  );
}
