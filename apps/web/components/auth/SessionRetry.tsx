'use client';

import { RotateCw } from 'lucide-react';

export function SessionRetry({ retry }: { retry: () => void }) {
  return (
    <section
      role='alert'
      className='mx-auto my-12 max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm'
    >
      <h2 className='text-xl font-semibold text-slate-900'>
        We couldn’t check your session
      </h2>
      <p className='my-3 text-sm leading-6 text-slate-600'>
        Check your connection or wait a moment, then try again.
      </p>
      <button
        type='button'
        onClick={retry}
        className='inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-800 px-4 font-medium text-white hover:bg-teal-900'
      >
        <RotateCw aria-hidden='true' size={16} /> Try again
      </button>
    </section>
  );
}
