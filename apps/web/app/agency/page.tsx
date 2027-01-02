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
  searchParams: Promise<{ orgId?: string; view?: string }>;
}) {
  const { orgId, view } = await searchParams;
  const user = await getCurrentUserFromCookies();
  if (!user) {
    const params = new URLSearchParams();
    if (
      typeof orgId === 'string' &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(orgId)
    )
      params.set('orgId', orgId);
    if (
      typeof view === 'string' &&
      ['certificates', 'spending', 'contractors', 'properties'].includes(view)
    )
      params.set('view', view);
    redirect(
      '/login?redirect=' +
        encodeURIComponent('/agency' + (params.size ? '?' + params : ''))
    );
  }
  if (user.role !== 'homeowner') redirect('/dashboard');
  const { data } = await serverSupabase.auth.admin.getUserById(user.id);
  const intent = readAgencyIntent(data?.user?.user_metadata);
  return (
    <AgencyDashboard
      key={[user.id, orgId, view].join(':')}
      userId={user.id}
      intent={intent}
      preferred={typeof orgId === 'string' ? orgId : undefined}
    />
  );
}
