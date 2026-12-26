import type { Metadata } from 'next';

const title = 'Beta waitlist | Mintenance';
const description =
  'Join the waitlist for the Mintenance invitation-only beta. Report property repairs, compare contractor quotes and track work through to payment.';

export const metadata: Metadata = {
  title,
  description,
  openGraph: {
    type: 'website',
    locale: 'en_GB',
    siteName: 'Mintenance',
    title,
    description,
  },
  twitter: {
    card: 'summary_large_image',
    site: '@mintenance',
    title,
    description,
  },
};

export default function ComingSoonLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
