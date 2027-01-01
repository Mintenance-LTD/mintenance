import type { Metadata } from 'next';
import { TrialReturnGate } from './TrialReturn';

export const metadata: Metadata = {
  title: 'Check your subscription | Mintenance',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function TrialReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string | string[] }>;
}) {
  const id = (await searchParams).session_id;
  const sessionId =
    typeof id === 'string' &&
    id.length <= 255 &&
    /^cs_(test|live)_[A-Za-z0-9_]+$/.test(id)
      ? id
      : null;
  return <TrialReturnGate key={sessionId} sessionId={sessionId} />;
}
