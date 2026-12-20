/**
 * JobsMap ViewModel
 *
 * Business logic for map-based job discovery (contractor view).
 * Fetches posted jobs from Supabase, calculates distance, sorts by proximity.
 *
 * @compliance MVVM - Business logic only
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { logger } from '../../../utils/logger';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import * as Location from 'expo-location';
import { radiusKmForRegion } from '../constants';
import {
  mapDiscoverRows,
  type DiscoverRow,
  type JobMapItem,
} from './discoverRowMapper';

// Row coercion/mapping + JobMapItem live in ./discoverRowMapper (split
// 2026-07-20 to stay under the 500-line gate). Re-exported so the screen's
// existing `import type { JobMapItem } from './viewmodels/ExploreMapViewModel'`
// keeps working.
export type { JobMapItem, DiscoverRow } from './discoverRowMapper';

export interface MapRegion {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
  coverageRadiusKm?: number;
}

interface JobsMapViewModel {
  region: MapRegion;
  // 2026-06-09: false until region resolves from profile coords/GPS; the
  // screen waits on it so the map opens on the user's area, not London.
  regionResolved: boolean;
  searchRadiusKm: number;
  jobs: JobMapItem[];
  searchQuery: string;
  selectedJob: JobMapItem | null;
  selectedCategory: string | null;
  loading: boolean;
  // 2026-05-26 audit-58 P2: distinct from `loading` and an empty
  // `jobs` array so the UI can tell "no jobs match this area" from
  // "the discover endpoint blew up". Cleared on each fetchJobs attempt.
  errorMessage: string | null;
  // 2026-05-27 audit-72 P1: /api/jobs/discover returns
  // { jobs: [], code: 'CONTRACTOR_NOT_VERIFIED' } for pending
  // contractors. Without surfacing this distinctly the screen shows a
  // normal empty marketplace with no path forward; the banner needs to
  // tell the user verification is required + offer a CTA.
  verificationRequired: boolean;
  jobCount: number;
  locationGranted: boolean;
  hasPanned: boolean;
  userLocation: { latitude: number; longitude: number } | null;
  handleRegionChange: (region: MapRegion) => void;
  handleSearch: (query: string) => void;
  handleJobSelect: (job: JobMapItem | null) => void;
  handleCategorySelect: (category: string | null) => void;
  handleFilterPress: () => void;
  locationError: string | null;
  locating: boolean;
  centerOnUser: () => void;
  refreshJobs: () => void;
  searchInRegion: (target?: MapRegion) => void;
}

const useJobsMapViewModel = (): JobsMapViewModel => {
  const { user } = useAuth();
  const isMounted = useRef(true);
  // Track initial region load so we don't fire hasPanned on mount
  const request = useRef(0);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const [region, setRegion] = useState<MapRegion>({
    latitude: 51.5074,
    longitude: -0.1278,
    latitudeDelta: 0.15,
    longitudeDelta: 0.15,
  });
  // Gate map + first job query until the real region resolves.
  const [regionResolved, setRegionResolved] = useState(false);
  const [searchRadiusKm, setSearchRadiusKm] = useState(
    radiusKmForRegion(region)
  );
  // Keep a ref so fetchJobs can read latest region without re-creating the callback
  const regionRef = useRef(region);
  regionRef.current = region;
  const searched = useRef<MapRegion | null>(null);

  const [jobs, setJobs] = useState<JobMapItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedJob, setSelectedJob] = useState<JobMapItem | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [userLocation, setUserLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [locationGranted, setLocationGranted] = useState(false);
  const [hasPanned, setHasPanned] = useState(false);
  // 2026-05-26 audit-58 P2: surface real discover failures instead of
  // letting them masquerade as "0 jobs".
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // 2026-05-27 audit-72 P1: distinct gate for the
  // CONTRACTOR_NOT_VERIFIED response code so the screen can render a
  // verification-blocked banner with a "Continue verification" CTA
  // instead of the standard "no jobs in this area" empty state.
  const [verificationRequired, setVerificationRequired] = useState(false);

  // Get user location on mount — prefers saved profile coordinates (home address), falls back to GPS
  useEffect(() => {
    isMounted.current = true;
    (async () => {
      try {
        // Prefer the saved profile lat/lng — home maintenance is done at
        // the user's home address. Routes through /api/users/profile so
        // the screen no longer reads the profiles table directly.
        try {
          if (user?.id) {
            // /api/users/profile returns `{ profile: { latitude, longitude, ... } }`.
            // Previous read used `profile?.latitude` directly — the shape
            // mismatch silently broke the saved-coords path, so the
            // screen ALWAYS fell through to GPS even when the user had a
            // saved home address. Fixed 2026-05-22.
            //
            // lat/lng come back from Supabase as strings (Postgres
            // NUMERIC), so coerce defensively before use.
            const response = await mobileApiClient.get<{
              profile?: {
                latitude?: number | string | null;
                longitude?: number | string | null;
              };
            }>('/api/users/profile');
            const rawLat = response?.profile?.latitude;
            const rawLng = response?.profile?.longitude;
            const lat = rawLat == null ? null : Number(rawLat);
            const lng = rawLng == null ? null : Number(rawLng);
            if (
              lat !== null &&
              lng !== null &&
              Number.isFinite(lat) &&
              Number.isFinite(lng) &&
              Math.abs(lat) <= 90 &&
              Math.abs(lng) <= 180 &&
              String(rawLat).trim() &&
              String(rawLng).trim() &&
              isMounted.current
            ) {
              const coords = { latitude: lat, longitude: lng };
              setUserLocation(coords);
              setRegion((prev) => ({ ...prev, latitude: lat, longitude: lng }));
              logger.info('Map centered on saved profile coordinates');
              return;
            }
          }
        } catch {
          // Profile coords unavailable — fall through to GPS
        }

        if (!isMounted.current) return;

        // A system prompt here can intercept the first filter tap. Use
        // existing permission for the fallback and ask only on Locate me.
        const { status } = await Location.getForegroundPermissionsAsync();
        if (!isMounted.current) return;

        if (status === 'granted') {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 10000,
          });
          if (!isMounted.current) return;
          const coords = {
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
          };
          setLocationGranted(true);
          setUserLocation(coords);
          setRegion((prev) => ({
            ...prev,
            latitude: coords.latitude,
            longitude: coords.longitude,
          }));
        }
        // If GPS denied and no profile coords, region stays as default (London)
      } catch (err) {
        logger.warn('Location initialisation failed', err);
      } finally {
        // Resolved in every path (coords / GPS / fallback / error).
        if (isMounted.current) setRegionResolved(true);
      }
    })();
    return () => {
      isMounted.current = false;
      request.current++;
    };
    // Mount-once location initialiser: it resolves the starting region from
    // profile coords/GPS and latches `regionResolved`. Adding `user?.id`
    // (which the lint rule wants) would re-run the whole GPS acquisition
    // whenever the auth object identity changes and re-latch the region,
    // yanking the map back from wherever the contractor had panned.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch jobs — uses regionRef so we don't re-create on every pan
  const fetchJobs = useCallback(
    async (target?: MapRegion) => {
      if (!isMounted.current || !regionResolved) return;
      const id = ++request.current;
      setLoading(true);
      try {
        // /api/jobs/discover does the posted+unassigned+geo-filter query
        // server-side and excludes jobs this contractor has bid on, so the
        // mobile screen no longer hits jobs/bids tables directly. The
        // text-search refinement still happens client-side via the
        // `filteredJobs` selector — too complex to push to a single ILIKE.
        //
        // Audit follow-up (2026-04-29): pass the current map region so
        // the server filters by distance (PostGIS-backed since the
        // 2026-07-17 cutover) instead of "newest 50 anywhere".
        const currentRegion = target ?? searched.current ?? regionRef.current;
        searched.current = currentRegion;
        const params = new URLSearchParams({ limit: '50' });
        if (selectedCategory) params.set('category', selectedCategory);
        if (
          currentRegion &&
          Number.isFinite(currentRegion.latitude) &&
          Number.isFinite(currentRegion.longitude)
        ) {
          params.set('latitude', String(currentRegion.latitude));
          params.set('longitude', String(currentRegion.longitude));
          // Zoom-aware radius — see radiusKmForRegion in ../constants.
          const radiusKm =
            currentRegion.coverageRadiusKm ?? radiusKmForRegion(currentRegion);
          params.set('radiusKm', String(radiusKm));
          setSearchRadiusKm(radiusKm);
        }

        let response: { jobs: DiscoverRow[]; code?: string };
        try {
          response = await mobileApiClient.get<{
            jobs: DiscoverRow[];
            code?: string;
          }>(`/api/jobs/discover?${params.toString()}`);
        } catch (err) {
          // 2026-05-26 audit-58 P2: previously logged + returned silently,
          // leaving `jobs` whatever stale set was on the map from the
          // last successful fetch. Contractors couldn't tell whether
          // the empty/stale view was real or a network/API failure.
          // Clear the list, raise an errorMessage the screen renders
          // as a retry banner, and stop the loading spinner so the
          // user gets out of the indeterminate state.
          if (id !== request.current) return;
          setVerificationRequired(false);
          logger.error('Error fetching jobs for map', err);
          const apiErr = err as { statusCode?: number; status?: number };
          const code = apiErr?.statusCode ?? apiErr?.status;
          const msg =
            code === 401 || code === 403
              ? 'You are signed out or do not have access to job discovery.'
              : 'Could not load nearby jobs. Tap to retry.';
          if (isMounted.current) {
            setJobs([]);
            setErrorMessage(msg);
            setLoading(false);
          }
          return;
        }
        // Successful fetch — clear any stale error banner.
        if (id !== request.current) return;
        if (isMounted.current) setErrorMessage(null);

        // 2026-05-27 audit-72 P1: /api/jobs/discover returns
        // { jobs: [], code: 'CONTRACTOR_NOT_VERIFIED' } when the
        // contractor's verification_status isn't 'verified' and they
        // aren't admin_verified. Previously we read jobs ?? [] and
        // silently rendered an empty marketplace — indistinguishable
        // from "no jobs in your area". Surface the gate distinctly so
        // the screen can render a verification-blocked banner with a
        // CTA back to the verification flow.
        if (response.code === 'CONTRACTOR_NOT_VERIFIED') {
          if (isMounted.current) {
            setVerificationRequired(true);
            setJobs([]);
          }
          return;
        }
        if (isMounted.current) setVerificationRequired(false);

        const data = response.jobs ?? [];

        const refLat = userLocation?.latitude ?? currentRegion.latitude;
        const refLng = userLocation?.longitude ?? currentRegion.longitude;

        const mapped = mapDiscoverRows(data, refLat, refLng);

        // Keep the original coordinates. Overlapping pins are grouped in the view.
        setSelectedJob(
          (previous) => mapped.find((job) => job.id === previous?.id) ?? null
        );
        if (isMounted.current) {
          setJobs(mapped);
        }
      } catch (err) {
        // Outer catch covers everything outside the inner mobileApiClient
        // try/catch above (geo math, mapping). Audit-58 P2: also surface
        // these so post-fetch crashes don't manifest as a silently empty
        // map.
        logger.error('Failed to fetch jobs for map', err);
        if (isMounted.current && request.current === id) {
          setJobs([]);
          setErrorMessage('Could not load nearby jobs. Tap to retry.');
        }
      } finally {
        if (isMounted.current && request.current === id) setLoading(false);
      }
      // `user?.id` is deliberate even though the body reads it only via the
      // API client's auth headers: a change of signed-in user must re-run the
      // fetch, because the server excludes the CALLER's bid jobs and now scores
      // matches against the CALLER's skills/city. Dropping it (as the lint rule
      // suggests) would leave one contractor looking at another's feed.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [userLocation, regionResolved, selectedCategory, user?.id]
  );

  useEffect(() => {
    // Wait for the real region so the first query uses the user's area.
    if (regionResolved) fetchJobs();
  }, [regionResolved, fetchJobs]);

  // Region change: set hasPanned only after initial load is done
  const handleRegionChange = useCallback((newRegion: MapRegion) => {
    regionRef.current = newRegion;
    setRegion(newRegion);
    const last = searched.current;
    if (last) {
      setHasPanned(
        Math.abs(newRegion.latitude - last.latitude) >
          last.latitudeDelta * 0.08 ||
          Math.abs(newRegion.longitude - last.longitude) >
            last.longitudeDelta * 0.08 ||
          Math.abs(newRegion.latitudeDelta - last.latitudeDelta) >
            last.latitudeDelta * 0.1 ||
          radiusKmForRegion(newRegion) !== radiusKmForRegion(last)
      );
    }
  }, []);
  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);
    setSelectedJob(null);
  }, []);

  const handleJobSelect = useCallback((job: JobMapItem | null) => {
    setSelectedJob(job);
  }, []);

  const handleCategorySelect = useCallback((category: string | null) => {
    setSelectedCategory(category);
    setSelectedJob(null);
  }, []);

  const handleFilterPress = useCallback(() => {
    logger.info('Filter button pressed');
  }, []);

  const centerOnUser = useCallback(async () => {
    if (locating) return;
    setLocating(true);
    setLocationError(null);
    try {
      const { status: existing } =
        await Location.getForegroundPermissionsAsync();
      let finalStatus = existing;
      if (existing !== 'granted') {
        const { status } = await Location.requestForegroundPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus === 'granted') {
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 10000,
        });
        const coords = {
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        };
        if (!isMounted.current) return;
        setLocationGranted(true);
        searched.current = null;
        setUserLocation(coords);
        setSelectedJob(null);
        setRegion({ ...coords, latitudeDelta: 0.15, longitudeDelta: 0.15 });
        setHasPanned(false);
      } else {
        setLocationError(
          'Location is off. Allow access in phone settings or move the map.'
        );
      }
    } catch (err) {
      logger.warn('Could not get current location', err);
      setLocationError('Location unavailable. Move the map or try again.');
    } finally {
      setLocating(false);
    }
  }, [locating]);
  const searchInRegion = useCallback(
    (target?: MapRegion) => {
      const next = target ?? regionRef.current;
      setLocationError(null);
      setSelectedJob(null);
      setHasPanned(false);
      setRegion(next);
      regionRef.current = next;
      void fetchJobs(next);
    },
    [fetchJobs]
  );
  const filteredJobs = jobs.filter((j) => {
    if (
      selectedCategory &&
      (j.category ?? '').toLowerCase() !== selectedCategory.toLowerCase()
    )
      return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        (j.title ?? '').toLowerCase().includes(q) ||
        (j.category ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return {
    region,
    regionResolved,
    searchRadiusKm,
    jobs: filteredJobs,
    searchQuery,
    selectedJob,
    selectedCategory,
    loading,
    errorMessage,
    verificationRequired,
    jobCount: filteredJobs.length,
    locationGranted,
    hasPanned,
    userLocation,
    handleRegionChange,
    handleSearch,
    handleJobSelect,
    handleCategorySelect,
    handleFilterPress,
    locationError,
    locating,
    centerOnUser,
    refreshJobs: () => void fetchJobs(),
    searchInRegion,
  };
};

// Keep backward-compatible export name
export const useExploreMapViewModel = useJobsMapViewModel;
