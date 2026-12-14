import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import DashboardLayout from '@/app/dashboard/layout';
import { getCurrentUserFromCookies } from '@/lib/auth';
export default async function PortfolioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUserFromCookies();
  // The page handles sign-in redirects, including CRM return destinations.
  if (user?.role !== 'homeowner') return <>{children}</>;
  return (
    <DashboardLayout>
      <HomeownerPageWrapper>{children}</HomeownerPageWrapper>
    </DashboardLayout>
  );
}
