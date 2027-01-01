import Link from 'next/link';
import type { ReactNode } from 'react';

export function ReturnToApp({ children }: { children?: ReactNode }) {
  return (
    <main className='mx-auto max-w-xl px-6 py-20 text-slate-900'>
      <p className='mb-4 text-sm font-semibold text-teal-800'>Mintenance</p>
      <h1 className='mb-4 text-3xl font-semibold'>Return to Mintenance</h1>
      <p className='mb-6 leading-relaxed'>
        If you started in the app, close this window and return to Mintenance.
        The app will check your subscription. You don’t need to sign in here.
      </p>
      {children ?? (
        <>
          <p className='mb-4'>
            If you started on the website, sign in and check your subscription
            settings before starting another checkout.
          </p>
          <Link href='/login' className='font-semibold text-teal-800 underline'>
            Sign in on the website
          </Link>
        </>
      )}
    </main>
  );
}
