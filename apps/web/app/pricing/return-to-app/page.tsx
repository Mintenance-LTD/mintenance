import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Return to Mintenance',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// A public landing page for the device browser. Only the authenticated app
// or signed web session can check billing details and confirm activation.
export default function ReturnToApp() {
  return (
    <main className='mx-auto max-w-xl px-6 py-20 text-slate-900'>
      <p className='mb-4 text-sm font-semibold text-teal-800'>Mintenance</p>
      <h1 className='mb-4 text-3xl font-semibold'>Return to Mintenance</h1>
      <p className='mb-6 leading-relaxed'>
        Close this window to return to the app. We’ll check your subscription
        there. If you’re using the website, sign in and open your subscription
        settings to check your plan before starting another checkout.
      </p>
      <Link href='/login' className='font-semibold text-teal-800 underline'>
        Sign in on the website
      </Link>
    </main>
  );
}
