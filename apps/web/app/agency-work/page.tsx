import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUserFromCookies } from '@/lib/auth';
import DashboardLayout from '@/app/dashboard/layout';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import { ContractorAccountShell } from '@/app/contractor/components/ContractorAccountShell';
import { AgencyWorkInbox } from './agency-work-inbox';

export const metadata: Metadata = { title: 'Agency work | Mintenance' };

export default async function AgencyWorkPage() {
  const user = await getCurrentUserFromCookies();
  if (!user) redirect('/login?redirect=/agency-work');
  if (user.role !== 'homeowner' && user.role !== 'contractor')
    redirect('/dashboard');
  return user.role === 'contractor' ? (
    <ContractorAccountShell authUser={user}>
      <AgencyWorkInbox viewer='contractor' />
    </ContractorAccountShell>
  ) : (
    <DashboardLayout>
      <HomeownerPageWrapper>
        <AgencyWorkInbox viewer='landlord' />
      </HomeownerPageWrapper>
    </DashboardLayout>
  );
}
