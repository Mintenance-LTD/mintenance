'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { usePropertyView } from '@/hooks/usePropertyView';

export function DashboardDestination({
  children,
}: {
  children: React.ReactNode;
}) {
  const { ready, view, enabled } = usePropertyView();
  const router = useRouter();
  const agency = enabled && ready && view === 'agency';
  useEffect(() => {
    if (agency) router.replace('/agency');
  }, [agency, router]);
  if (agency)
    return (
      <p role='status' className='p-8'>
        Opening your agency dashboard…
      </p>
    );
  return children;
}
