import type { Metadata } from 'next';
import { ReturnToApp } from '@/components/checkout/ReturnToApp';

export const metadata: Metadata = {
  title: 'Return to Mintenance',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// A public landing page for the device browser. Only the authenticated app
// or signed web session can check billing details and confirm activation.
export default function ReturnToAppPage() {
  return <ReturnToApp />;
}
