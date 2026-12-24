import './globals.css';
import '../styles/professional-design-system.css';
import '../styles/responsive.css';
import '../styles/print.css';
import '../styles/animations-enhanced.css';
import { Inter, Geist } from 'next/font/google';
import { cookies } from 'next/headers';
import CookieConsent from '../components/CookieConsent';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { ChunkLoadErrorBoundary } from '../components/ChunkLoadErrorBoundary';
import { Providers } from './providers';
import { WebVitalsMonitor } from '../components/monitoring/WebVitalsMonitor';
import { ChunkRetryHandler } from './chunk-retry-handler';
import { SessionMonitor } from '../components/session/SessionMonitor';

// Optimize font loading. 2026-07-17 — Mint Editorial typography
// switched from the Instrument Serif editorial display face to Inter
// (see apps/web/styles/mint-editorial.css --me-font-display for the
// full rationale). Instrument Serif is no longer referenced anywhere
// in the app, so its next/font load has been dropped entirely.
//
//   --me-font-display → Inter (weight 600)
//   --me-font-body    → Geist (modern geometric sans, 400)
//   --me-font-ui      → Geist (same as body)
//
// Inter is also retained for legacy surfaces that haven't migrated to
// the Mint Editorial tokens yet.
const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});
const geist = Geist({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-geist',
});
// import { PerformanceDashboard } from '../components/PerformanceDashboard' // Temporarily disabled for testing

export const metadata = {
  // Keep absolute Open Graph/Twitter asset URLs stable in production. The
  // localhost fallback is only for local builds where no public URL is set.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  ),
  title: 'Mintenance — Hire Local Tradespeople For Home Projects',
  description:
    'Connect with local tradespeople, compare quotes, and manage home maintenance projects with payments processed by Stripe.',
  icons: {
    icon: '/assets/favicon.png',
    apple: '/assets/icon.png',
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Mint Editorial Phase-1 theme toggle. Read from cookie set by the
  // server action triggered by the floating switch (see
  // app/api/theme/route.ts). Default empty so the legacy look is
  // untouched on every surface that hasn't been migrated.
  const cookieStore = await cookies();
  const theme =
    cookieStore.get('mintenance-theme')?.value === 'mint-editorial'
      ? 'mint-editorial'
      : undefined;

  return (
    <html lang='en' suppressHydrationWarning data-theme={theme}>
      <head>
        <meta
          name='google-site-verification'
          content='zfWFG_NoXycV7PpDWfyay0pGd43LOhPtHuevhTkwpnE'
        />
        {process.env.NEXT_PUBLIC_SUPABASE_URL && (
          <link rel='preconnect' href={process.env.NEXT_PUBLIC_SUPABASE_URL} />
        )}
      </head>
      <body className={`${inter.variable} ${geist.variable}`}>
        {/* Skip-to-content link for keyboard and screen reader users */}
        <a
          href='#main-content'
          className='sr-only focus:not-sr-only focus:absolute focus:z-[9999] focus:top-4 focus:left-4 focus:px-4 focus:py-2 focus:bg-white focus:text-teal-700 focus:rounded-lg focus:shadow-lg focus:font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500'
        >
          Skip to content
        </a>
        <ChunkLoadErrorBoundary>
          <Providers>
            <ChunkRetryHandler />
            <ErrorBoundary>
              {children}
              <CookieConsent />
              <WebVitalsMonitor />
              <SessionMonitor />
              {/* <PerformanceDashboard /> */}
            </ErrorBoundary>
          </Providers>
        </ChunkLoadErrorBoundary>
      </body>
    </html>
  );
}
