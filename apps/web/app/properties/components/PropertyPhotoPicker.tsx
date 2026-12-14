'use client';

import { useState } from 'react';
import { ImagePlus } from 'lucide-react';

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
    if (next.some((f) => !f.type.startsWith('image/') || !f.size))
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
          accept='image/*'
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
