'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, Share2 } from 'lucide-react';
import { safeCopyToClipboard } from '@/lib/utils/clipboard';

export function ProfileSharing({ contractorId }: { contractorId: string }) {
  const path = '/contractors/' + contractorId;
  const [origin, setOrigin] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const url = origin + path;

  async function copy() {
    const ok = await safeCopyToClipboard(url);
    setMessage(
      ok
        ? 'Profile link copied.'
        : 'Select the link above and copy it manually.'
    );
  }

  async function share() {
    setMessage('');
    try {
      await navigator.share({ title: 'My Mintenance profile', url });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      setMessage('Sharing is unavailable. Use Copy link instead.');
    }
  }

  return (
    <section
      aria-label='Profile sharing'
      className='rounded-2xl border border-emerald-900/15 bg-white p-5 sm:p-6'
    >
      <h2 className='text-xl font-bold text-slate-900'>
        Share your contractor profile
      </h2>
      <p className='mt-1 text-sm text-slate-700'>
        <Link className='font-semibold underline text-teal-800' href={path}>
          Preview your public profile
        </Link>{' '}
        before sharing it with customers.
      </p>
      <div className='mt-4 flex flex-wrap items-center gap-2'>
        <input
          aria-label='Profile link'
          className='min-h-11 min-w-0 flex-auto rounded-xl bg-slate-50 border border-slate-300 px-3 text-sm text-slate-800'
          value={url}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          type='button'
          disabled={!origin}
          onClick={copy}
          className='inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-800 px-4 text-sm font-semibold text-white hover:bg-teal-900'
        >
          <Copy aria-hidden size={16} /> Copy link
        </button>
        {origin && typeof navigator.share === 'function' && (
          <button
            type='button'
            onClick={share}
            className='inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-50 px-4 text-sm font-semibold text-teal-900 hover:bg-emerald-100'
          >
            <Share2 aria-hidden size={16} /> Share
          </button>
        )}
      </div>
      <p role='status' className='text-sm text-teal-900 empty:hidden mt-2'>
        {message}
      </p>
    </section>
  );
}
