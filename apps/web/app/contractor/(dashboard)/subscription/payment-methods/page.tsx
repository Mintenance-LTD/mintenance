import { getCurrentUserFromCookies } from '@/lib/auth';
import { redirect } from 'next/navigation';

// Preserve old subscription bookmarks without mounting the homeowner card flow.
export default async function ContractorPaymentMethodsPage() {
  const user = await getCurrentUserFromCookies();
  if (user?.role !== 'contractor') redirect('/login');
  redirect('/contractor/settings?section=payments');
}
