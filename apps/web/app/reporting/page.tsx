import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUserFromCookies } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Reporting | Mintenance',
  description:
    'View analytics and reports for your property maintenance projects and spending.',
};

export default async function ReportingPage() {
  const user = await getCurrentUserFromCookies();
  if (!user) redirect('/login?redirect=/reporting');
  redirect(user.role === 'contractor' ? '/contractor/reporting' : '/analytics');
}
