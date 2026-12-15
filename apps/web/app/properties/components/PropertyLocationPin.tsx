'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, MapPin } from 'lucide-react';
import { DynamicGoogleMap } from '@/components/maps/DynamicGoogleMap';

export type PropertyPin = { latitude: number; longitude: number };
type Props = {
  postcode: string;
  saved?: PropertyPin | null;
  value: PropertyPin | null;
  onChange: (pin: PropertyPin | null) => void;
};

export function PropertyLocationPin({
  postcode,
  saved,
  value,
  onChange,
}: Props) {
  const [centre, setCentre] = useState<PropertyPin | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const onLoad = useCallback((instance: google.maps.Map) => {
    instance.setOptions({
      fullscreenControl: false,
      gestureHandling: 'greedy',
    });
    setMap(instance);
  }, []);

  const open = async () => {
    setError('');
    if (value || saved) return setCentre(value || saved || null);
    if (!postcode.trim())
      return setError('Enter a UK postcode to find the area first.');
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const response = await fetch(
        '/api/geocode?address=' + encodeURIComponent(postcode.trim()),
        {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10000),
          ]),
          cache: 'no-store',
        }
      );
      if (response.status === 429)
        return setError('Too many lookups. Try again in a minute.');
      if (!response.ok) throw new Error();
      const { latitude, longitude } = await response.json();
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
        throw new Error();
      setCentre({ latitude, longitude });
    } catch {
      if (!controller.signal.aborted)
        setError(
          'Could not find the area. Check the full postcode or save without a pin.'
        );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const close = () => {
    setCentre(null);
    setMap(null);
    setError('');
  };
  const confirm = () => {
    const point = map?.getCenter();
    if (!point) return;
    const latitude = point.lat(),
      longitude = point.lng();
    if (
      !(latitude >= 49 && latitude <= 61 && longitude >= -9 && longitude <= 2)
    ) {
      return setError('Move the pin back to a UK address.');
    }
    onChange({ latitude, longitude });
    close();
  };

  return (
    <section
      aria-label='Property map pin'
      className='mt-4 rounded-2xl border border-emerald-900/15 bg-emerald-50/50 p-4 text-slate-900'
    >
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div className='min-w-0 flex-1 basis-52'>
          <h3 className='flex items-center gap-2 font-semibold'>
            {value ? (
              <Check size={18} aria-hidden />
            ) : (
              <MapPin size={18} aria-hidden />
            )}
            {value ? 'Pin selected' : 'Property location'}
          </h3>
          <p className='mt-1 text-sm leading-5 text-slate-700' role='status'>
            {centre
              ? 'Move the map under the pin. Drag or use the arrow keys, then zoom in to check the building.'
              : value
                ? 'Save the property to keep this pin for future jobs.'
                : saved
                  ? 'Check the saved location or move the pin to the building.'
                  : 'Postcodes cover several addresses. Add a pin to help locate the building for future jobs.'}
          </p>
        </div>
        {!centre && (
          <button
            type='button'
            disabled={loading}
            onClick={open}
            className='min-h-11 rounded-xl border border-teal-700 bg-white px-4 text-sm font-semibold text-teal-900 hover:bg-teal-50'
          >
            {loading
              ? 'Finding area…'
              : value || saved
                ? 'Adjust pin'
                : 'Add map pin'}
          </button>
        )}
      </div>
      {centre && (
        <>
          <div className='mt-3 overflow-hidden rounded-xl'>
            <DynamicGoogleMap
              center={{ lat: centre.latitude, lng: centre.longitude }}
              zoom={18}
              onMapLoad={onLoad}
              style={{ height: 300, width: '100%' }}
            >
              {map && (
                <MapPin
                  aria-hidden
                  size={38}
                  strokeWidth={1.7}
                  className='pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full fill-teal-800 text-white drop-shadow-md'
                />
              )}
            </DynamicGoogleMap>
          </div>
          <div className='mt-3 flex flex-wrap gap-2'>
            <button
              type='button'
              disabled={!map}
              onClick={confirm}
              className='min-h-11 rounded-xl bg-teal-800 px-4 text-sm font-semibold text-white disabled:opacity-50'
            >
              Use this pin
            </button>
            <button
              type='button'
              onClick={close}
              className='min-h-11 px-3 text-sm font-semibold text-teal-900'
            >
              Cancel
            </button>
          </div>
        </>
      )}
      {!centre && value && (
        <button
          type='button'
          className='mt-2 min-h-10 text-sm font-medium text-teal-900 underline'
          onClick={() => onChange(null)}
        >
          Undo pin change
        </button>
      )}
      {error && (
        <p role='alert' className='mt-2 text-sm text-red-800'>
          {error}
        </p>
      )}
    </section>
  );
}
