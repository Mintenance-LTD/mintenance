'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ImagePlus } from 'lucide-react';

const formats = [
  'jpeg',
  'jpg',
  'png',
  'gif',
  'webp',
  'bmp',
  'heic',
  'heif',
].map((type) => 'image/' + type);

// Render decoded pixels only. Never assign an upload, object URL or user
// string to an HTML source, and release the bitmap even after unmount.
export function PropertyPhotoPreview({
  file,
  alt,
  className,
  style,
}: {
  file: File;
  alt: string;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setUnavailable(false);
    async function draw() {
      if (!formats.includes(file.type)) throw new Error();
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = ref.current;
        if (cancelled || !canvas) return;
        const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error();
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {
        bitmap.close();
      }
    }
    void draw().catch(() => {
      if (!cancelled) setUnavailable(true);
    });
    return () => {
      cancelled = true;
    };
  }, [file]);
  return (
    <>
      {unavailable && <span className='text-sm'>Preview unavailable</span>}
      <canvas
        hidden={unavailable}
        ref={ref}
        role='img'
        aria-label={alt}
        style={style}
        className={className}
      />
    </>
  );
}

export function PropertyPhotoPicker({
  onFiles,
  count,
  disabled,
}: {
  onFiles: (files: File[]) => void;
  count: number;
  disabled: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  function choose(files: FileList | null) {
    if (!files?.length || disabled) return;
    const next = Array.from(files);
    if (next.length + count > 10)
      return setError('Choose up to 10 new photos at a time.');
    if (next.some((f) => !formats.includes(f.type) || !f.size))
      return setError('Choose an image file for each photo.');
    if (next.some((f) => f.size > 4 * 1024 * 1024))
      return setError('Each photo must be 4 MB or smaller.');
    setError('');
    onFiles(next);
  }
  return (
    <div>
      <label
        className={
          'flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center text-sm focus-within:ring-2 focus-within:ring-teal-700 ' +
          (dragging
            ? 'border-teal-600 bg-teal-50'
            : 'border-slate-300 bg-slate-50 hover:border-teal-600')
        }
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(!disabled);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          choose(e.dataTransfer.files);
        }}
      >
        <ImagePlus size={26} className='text-teal-800' aria-hidden />
        <strong className='text-teal-800'>
          Choose photos or drop them here
        </strong>
        <span className='text-slate-600'>Up to 10 photos · 4 MB each</span>
        <input
          className='sr-only'
          type='file'
          disabled={disabled}
          multiple
          accept={formats.join(',')}
          aria-label='Choose property photos'
          onChange={(e) => {
            choose(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {error && (
        <p className='mt-2 text-sm text-red-700' role='alert'>
          {error}
        </p>
      )}
    </div>
  );
}
