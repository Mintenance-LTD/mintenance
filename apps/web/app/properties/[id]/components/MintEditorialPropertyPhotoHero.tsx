'use client';
/* eslint-disable @next/next/no-img-element */
import { useState, useRef } from 'react';
import Link from 'next/link';
import {
  Camera,
  Expand,
  ChevronLeft,
  ChevronRight,
  X,
  Plus,
} from 'lucide-react';
import type { PropertyShape } from './MintEditorialPropertyCards';

export function PhotoHero({ property }: { property: PropertyShape }) {
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const photos = property.images;
  const edit = `/properties/${property.id}/edit`;
  const current = photos[index];
  const unavailable = current === failed;
  const go = (step: number) =>
    setIndex((i) => (i + photos.length + step) % photos.length);
  const controls =
    photos.length > 1 ? (
      <div className='pw-gallery-controls'>
        <button
          type='button'
          aria-label='Previous photo'
          onClick={() => go(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span aria-live='polite'>
          {index + 1} / {photos.length}
        </span>
        <button type='button' aria-label='Next photo' onClick={() => go(1)}>
          <ChevronRight size={18} />
        </button>
      </div>
    ) : null;
  const picture = unavailable ? (
    <span className='pw-gallery-missing'>Photo unavailable</span>
  ) : (
    <img
      src={current}
      alt={`${property.name} photo ${index + 1} of ${photos.length}`}
      onError={() => setFailed(current)}
    />
  );
  if (!photos.length)
    return (
      <Link href={edit} className='pw-gallery-empty'>
        <Camera size={30} aria-hidden />
        Add photos
      </Link>
    );
  return (
    <div className='pw-gallery'>
      {picture}
      <Link href={edit}>
        <Plus size={15} /> Add photo
      </Link>
      <button
        type='button'
        disabled={unavailable}
        className='pw-expand'
        aria-label='Enlarge property photo'
        onClick={() => dialog.current?.showModal()}
      >
        <Expand size={17} />
      </button>
      {controls}
      <dialog
        ref={dialog}
        aria-label='Property photos'
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') go(1);
          if (event.key === 'ArrowLeft') go(-1);
        }}
      >
        {picture}
        {controls}
        <button
          className='pw-expand'
          type='button'
          aria-label='Close gallery'
          onClick={() => dialog.current?.close()}
        >
          <X size={20} />
        </button>
      </dialog>
    </div>
  );
}
