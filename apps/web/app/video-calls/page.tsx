import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Video calls | Mintenance',
  description: 'Use job messages to discuss your repair.',
  robots: { index: false, follow: false },
};

export default function VideoCallsPage() {
  return (
    <main className='mx-auto max-w-xl px-6 py-16'>
      <h1 className='text-2xl font-semibold'>Video calls are unavailable</h1>
      <p className='my-4'>
        You can still discuss a repair and share photos in your job messages. If
        you arranged a call, use the job conversation to agree how to meet.
      </p>
      <Link href='/messages' className='font-semibold underline'>
        Open messages
      </Link>
    </main>
  );
}
