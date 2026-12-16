'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DynamicGoogleMap } from '@/components/maps';
import { MapPin, MapPinOff } from 'lucide-react';
import {
  drawCoverageCircles,
  updateMapMarkers,
  type MapJob,
  type CoverageAreaForMap,
  type ContractorLocationForMap,
} from './DiscoverMapMarkers';
import type { DiscoverJob } from './DiscoverJobCard';

type LocatedJob = DiscoverJob & { lat?: number; lng?: number };
interface Props {
  jobs: LocatedJob[];
  location?: ContractorLocationForMap | null;
  areas: CoverageAreaForMap[];
  highlight: string | null;
  onCards: () => void;
}

export function DiscoverMap({
  jobs,
  location,
  areas,
  highlight,
  onCards,
}: Props) {
  const router = useRouter();
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const listener = useRef<google.maps.MapsEventListener | null>(null);
  const active = jobs.find((job) => job.id === highlight);
  // The Google loader creates a new map whenever onMapLoad changes.
  // Keep this callback stable across pointer movement, filters and saves.
  const load = useCallback((instance: google.maps.Map) => {
    listener.current?.remove();
    listener.current = instance.addListener?.('tilesloaded', () =>
      setPhase('ready')
    );
    setMap(instance);
  }, []);
  useEffect(() => () => listener.current?.remove(), []);
  const fail = useCallback(() => {
    listener.current?.remove();
    setMap(null);
    setPhase('failed');
  }, []);
  useEffect(() => {
    if (phase !== 'loading') return;
    // Give the shared script loader time to finish its own 15s wait. Once
    // Google supplies a map instance, start a separate wait for real tiles.
    const timer = setTimeout(fail, map ? 12000 : 18000);
    return () => clearTimeout(timer);
  }, [phase, attempt, map, fail]);
  useEffect(() => {
    if (!map) return;
    const circles = drawCoverageCircles(map, [], areas);
    return () => circles.forEach((c) => c.setMap(null));
  }, [map, areas]);
  useEffect(() => {
    if (!map) return;
    const pins = jobs.map((j) => ({
      ...j,
      property: j.property ?? null,
      building_assessments:
        j.building_assessments as MapJob['building_assessments'],
    }));
    const markers = updateMapMarkers(map, [], pins, location ?? null, (id) =>
      router.push('/contractor/bid/' + encodeURIComponent(id) + '/details')
    );
    return () => markers.forEach((m) => m.setMap(null));
  }, [map, jobs, location, router]);
  useEffect(() => {
    if (map && active?.lat != null && active.lng != null)
      map.panTo({ lat: active.lat, lng: active.lng });
  }, [active, map]);
  if (phase === 'failed')
    return (
      <div
        data-map-state='error'
        className='flex min-h-60 flex-col items-center justify-center gap-3 rounded-2xl border bg-white p-6 text-center'
      >
        <MapPinOff aria-hidden className='text-teal-800' />
        <p role='status' className='font-semibold'>
          Map unavailable
        </p>
        <p className='text-sm'>
          You can still compare jobs, save them and bid.
        </p>
        <div className='flex flex-wrap justify-center gap-2'>
          <button
            type='button'
            className='rounded-lg border px-4 py-3'
            onClick={() => {
              setAttempt((n) => n + 1);
              setPhase('loading');
            }}
          >
            Retry map
          </button>
          <button
            type='button'
            className='rounded-lg bg-teal-800 px-4 py-3 text-white'
            onClick={onCards}
          >
            Browse cards
          </button>
        </div>
      </div>
    );
  const first = jobs.find((j) => j.lat != null && j.lng != null);
  return (
    <section
      aria-label='Job locations'
      className='overflow-hidden rounded-2xl border border-[var(--me-line)] bg-white shadow-sm'
    >
      <div className='flex items-center gap-2 px-4 py-3 text-sm font-semibold'>
        <MapPin size={17} className='shrink-0 text-teal-800' />
        <span className='truncate'>
          {active ? 'On map · ' + active.title : 'Job locations'}
        </span>
        {phase === 'loading' && (
          <span className='ml-auto shrink-0 text-xs font-normal'>
            Loading streets…
          </span>
        )}
      </div>
      <div className='h-[min(36vh,320px)] min-h-56 lg:h-[clamp(360px,57vh,660px)]'>
        <DynamicGoogleMap
          key={attempt}
          center={{
            lat: location?.latitude ?? areas[0]?.lat ?? first?.lat ?? 51.5074,
            lng: location?.longitude ?? areas[0]?.lng ?? first?.lng ?? -0.1278,
          }}
          zoom={12}
          onMapLoad={load}
          onMapError={fail}
          style={{ width: '100%', height: '100%' }}
        />
      </div>
    </section>
  );
}
