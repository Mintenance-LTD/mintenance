'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, Film, Check } from 'lucide-react';
import { SCAN_MS } from '@mintenance/shared/wall-scan/wallScan';
import { startWallVideo, type WallFrame } from './wallVideo';

export function LocalPhoto({
  file,
  alt,
  className,
}: {
  file: File;
  alt: string;
  className: string;
}) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // A local object URL cannot go through the Next.js image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={image} alt={alt} className={className} />;
}

type Props = {
  remaining: number;
  add: (files: File[]) => void;
};
const action =
  'inline-flex items-center justify-center gap-2 rounded-full min-h-11 px-5 py-2 font-semibold bg-[var(--me-brand)] text-[var(--me-on-brand)] disabled:opacity-50';
const secondary =
  'inline-flex items-center justify-center gap-2 rounded-full min-h-11 border border-[var(--me-line)] px-5 py-2 font-semibold bg-[var(--me-surface)]';

export function WallScanner({ remaining, add }: Props) {
  const [frames, setFrames] = useState<WallFrame[]>([]);
  const [selected, setSelected] = useState<File[]>([]);
  const [hint, setHint] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [active, setActive] = useState(false);
  const [reload, setReload] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const session = useRef<ReturnType<typeof startWallVideo> | null>(null);

  function reset() {
    session.current?.cancel();
    session.current = null;
    setActive(false);
    setFrames([]);
    setSelected([]);
    setHint('');
    setElapsed(0);
    setReload(false);
  }

  useEffect(() => {
    function stop() {
      if (!session.current) return;
      reset();
      setHint('The scan stopped when you left this page.');
    }
    function visibility() {
      if (document.hidden) stop();
    }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', stop);
      session.current?.cancel();
    };
  }, []);

  function begin(clip?: File) {
    if (!video.current || session.current) return;
    reset();
    // A client-side navigation can retain the previous document's camera policy.
    const policy = (
      document as Document & {
        featurePolicy?: { allowsFeature: (feature: string) => boolean };
      }
    ).featurePolicy;
    if (!clip && policy?.allowsFeature('camera') === false) {
      setHint(
        'Reopen this page to request camera access. Reopening clears selected photos.'
      );
      setReload(true);
      return;
    }
    setActive(true);
    setHint(clip ? 'Opening your video…' : 'Waiting for the camera…');
    session.current = startWallVideo(video.current, clip, {
      progress: (seconds, message) => {
        setElapsed(seconds);
        setHint(message);
      },
      error: (message) => {
        session.current = null;
        setActive(false);
        setHint(message);
        setReload(true);
      },
      review: (views) => {
        session.current = null;
        setActive(false);
        setFrames(views);
        setHint('');
      },
    });
  }
  const chosen = selected.slice(0, remaining);
  const reviewing = frames.length > 0;

  return (
    <div className='mb-5 rounded-2xl border border-[var(--me-line)] bg-[var(--me-bg-2)] p-4 sm:p-6 text-[var(--me-ink)]'>
      <h3 className='font-semibold text-lg'>
        {reviewing ? 'Review your wall scan' : 'Scan a wall'}
      </h3>
      <p className='mt-1 mb-3 text-sm'>
        {reviewing
          ? 'Choose up to ' +
            remaining +
            (remaining === 1 ? ' view' : ' views') +
            ' to add to your photos.'
          : 'Move slowly along the wall for up to ' +
            SCAN_MS / 1000 +
            ' seconds. Pause over each mark and include a fixed edge. Mint AI picks clear frames automatically.'}
      </p>
      <div hidden={!active} className='mx-auto max-w-sm relative'>
        <video
          muted
          playsInline
          ref={video}
          aria-label='Wall scan preview'
          className='w-full aspect-square object-cover bg-black rounded-xl'
        />
        <div
          aria-hidden='true'
          className='absolute inset-[41%] rounded-full border-2 border-white'
        />
        <div className='absolute top-3 left-3 text-sm text-white bg-black/70 rounded-full px-3 py-1 tabular-nums'>
          {elapsed} / {SCAN_MS / 1000} s
        </div>
      </div>
      {hint && (
        <p role='status' className='my-3 font-medium'>
          {hint}
        </p>
      )}
      {reviewing && (
        <div className='grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4'>
          {frames.map(({ file, time }) => {
            const picked = chosen.includes(file);
            return (
              <button
                type='button'
                key={time}
                aria-pressed={picked}
                disabled={!picked && chosen.length >= remaining}
                className={
                  'text-sm relative p-1 rounded-xl border-2 disabled:opacity-60 ' +
                  (picked ? 'border-[var(--me-brand)]' : 'border-transparent')
                }
                onClick={() =>
                  setSelected(
                    picked
                      ? chosen.filter((f) => f !== file)
                      : [...chosen, file]
                  )
                }
              >
                <LocalPhoto
                  file={file}
                  alt=''
                  className='w-full aspect-square object-cover rounded-lg mb-1'
                />
                {(time / 1000).toFixed(1)} s
                {picked && (
                  <Check
                    aria-hidden='true'
                    className='absolute right-2 top-2 rounded-full p-1 h-7 w-7 text-white bg-emerald-900'
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
      <div className='flex flex-col sm:flex-row flex-wrap gap-2'>
        {reviewing ? (
          <button
            type='button'
            disabled={!chosen.length}
            className={action}
            onClick={() => {
              add(chosen);
              reset();
            }}
          >
            Add selected views ({chosen.length})
          </button>
        ) : active ? (
          <button
            type='button'
            className={action}
            onClick={() => session.current?.finish()}
          >
            Finish scan
          </button>
        ) : (
          <>
            <button type='button' className={action} onClick={() => begin()}>
              <Camera size={18} aria-hidden='true' />
              Start camera scan
            </button>
            <button
              type='button'
              className={secondary}
              onClick={() => picker.current?.click()}
            >
              <Film size={18} aria-hidden='true' />
              Choose a video
            </button>
            <input
              ref={picker}
              type='file'
              aria-label='Choose wall video'
              accept='video/*'
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) begin(file);
              }}
            />
            {reload && (
              <button
                type='button'
                className={secondary}
                onClick={() => window.location.reload()}
              >
                Reopen page
              </button>
            )}
          </>
        )}
        {(reviewing || active) && (
          <button type='button' className={secondary} onClick={reset}>
            {reviewing ? 'Discard scan' : 'Cancel scan'}
          </button>
        )}
      </div>
      <p className='mt-3 text-sm text-[var(--me-ink-2)]'>
        Video stays on this device. Only the photos you select are sent when you
        press <strong>Analyze with Mint AI</strong>. A scan cannot confirm damp.
      </p>
    </div>
  );
}
