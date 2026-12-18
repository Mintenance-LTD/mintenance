import { getCurrentUserFromCookies } from '@/lib/auth';
import { ContractorAccountShell } from '@/app/contractor/components/ContractorAccountShell';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import DashboardLayout from '@/app/dashboard/layout';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Notifications | Mintenance',
};

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUserFromCookies();
  if (!user) redirect('/login?redirect=/notifications');
  if (user.role === 'contractor')
    return (
      <ContractorAccountShell authUser={user}>
        {children}
      </ContractorAccountShell>
    );
  if (user.role === 'homeowner')
    return (
      <DashboardLayout>
        <HomeownerPageWrapper>{children}</HomeownerPageWrapper>
      </DashboardLayout>
    );
  return <>{children}</>;
}
