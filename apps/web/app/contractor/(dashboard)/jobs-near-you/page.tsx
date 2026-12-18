import { getCurrentUserFromCookies } from '@/lib/auth';
import { redirect } from 'next/navigation';

export const metadata = {
  title: 'Jobs Near You | Mintenance',
  description: 'Find jobs near your location',
};

export default async function JobsNearYouPage() {
  const user = await getCurrentUserFromCookies();

  if (!user || user.role !== 'contractor') {
    redirect('/login');
  }

  // Use the same location permissions and approximate coordinates as Discover.
  redirect('/contractor/discover?sort=distance');
}
