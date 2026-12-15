import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUserFromCookies } from '@/lib/auth';
import { ProfileSharing } from '../../components/ProfileSharing';

export const metadata = {
  title: 'Profile sharing | Mintenance',
  robots: { index: false, follow: false },
};

export default async function SocialPage() {
  const user = await getCurrentUserFromCookies();
  if (user?.role !== 'contractor') redirect('/login');
  return (
    <div className='mx-auto max-w-3xl space-y-5 p-4 sm:p-8'>
      <Link
        className='inline-flex min-h-11 items-center font-semibold text-teal-800'
        href='/contractor/marketing'
      >
        ← Back to marketing
      </Link>
      <h1 className='text-3xl font-bold'>Profile sharing</h1>
      <ProfileSharing contractorId={user.id} />
      <Link
        className='inline-flex min-h-11 items-center font-semibold text-teal-800 underline'
        href='/contractor/profile'
      >
        Update profile
      </Link>
    </div>
  );
}
