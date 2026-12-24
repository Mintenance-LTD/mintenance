'use client';
import React, { useEffect, useRef } from 'react';
import type { DemoReview, Sign } from './demo-review';

const signs: Record<Sign, string> = {
  crack: 'crack',
  staining: 'staining',
  corrosion: 'corrosion',
  surface_loss: 'surface loss',
  other: 'surface change',
};

export function AssessmentResults({
  result,
  reset,
}: {
  result: DemoReview;
  reset: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [result]);
  const urgent = result.action === 'urgent';
  const retake = result.action === 'retake';
  return (
    <section
      aria-labelledby='next-step'
      className='p-6 rounded-xl border space-y-4 bg-[var(--me-surface)]'
    >
      <div role={urgent ? 'alert' : 'status'} aria-atomic='true'>
        <h2
          ref={heading}
          tabIndex={-1}
          id='next-step'
          className='text-2xl font-semibold mb-3'
        >
          {urgent
            ? 'Potential serious hazard. Keep away and get urgent help.'
            : retake
              ? 'Retake the photo only if safe.'
              : 'Arrange a professional inspection.'}
        </h2>
        <p>
          If anyone is in immediate danger, move to safety and call 999 in the
          UK. Do not wait for a photo check.
        </p>
      </div>
      {retake && (
        <p>
          {result.retakePhoto
            ? 'Photo ' + result.retakePhoto + ' needs more detail.'
            : 'The evidence was insufficient.'}{' '}
          Try even lighting, a sharp close-up and a wider view from a safe
          location.
        </p>
      )}
      {!urgent && !retake && result.signs.length > 0 && (
        <p>
          Ask the inspector about these possible visible signs:{' '}
          {result.signs.map((kind) => signs[kind]).join(', ')}.
        </p>
      )}
      <p>
        This check can miss hazards and cannot establish a diagnosis, safety or
        repair cost. Ask a qualified professional to inspect the property in
        person. No appointment has been booked.
      </p>
      {!urgent && (
        <button
          type='button'
          className='underline font-semibold'
          onClick={reset}
        >
          Choose different photos
        </button>
      )}
    </section>
  );
}
