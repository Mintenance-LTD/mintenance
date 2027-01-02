import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUserFromCookies } from '@/lib/auth';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { readAgencyIntent } from '@/lib/validation/agency-intent';
import { AgencyDashboard } from './AgencyDashboard';

export const metadata: Metadata = {
  title: 'Agency dashboard | Mintenance',
  robots: { index: false, follow: false },
};

export default async function AgencyPage({
  searchParams,
}: {
  searchParams: Promise<{ orgId?: string }>;
}) {
  const user = await getCurrentUserFromCookies();
  if (!user) redirect('/login?redirect=%2Fagency');
  if (user.role !== 'homeowner') redirect('/dashboard');
  const { orgId } = await searchParams;
  const { data } = await serverSupabase.auth.admin.getUserById(user.id);
  const intent = readAgencyIntent(data?.user?.user_metadata);
  return (
    <AgencyDashboard
      key={user.id}
      userId={user.id}
      intent={intent}
      preferred={typeof orgId === 'string' ? orgId : undefined}
    />
  );
}
