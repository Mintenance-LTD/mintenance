const path = require('path');

// Enable bundle analyzer when ANALYZE env is set
const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
});

// Validate environment variables at build time
if (process.env.NODE_ENV !== 'test') {
  try {
    const fs = require('fs');
    const envPath = path.join(__dirname, '.env.local');
    if (fs.existsSync(envPath)) {
      require('dotenv').config({ path: envPath });
    }
  } catch (error) {
    console.error('Build failed: Environment validation error', error);
    process.exit(1);
  }
}

const nextConfig = {
  // NOTE: output: 'standalone' removed — Vercel has its own serverless function
  // packaging pipeline and standalone mode interferes with it, causing all
  // serverless functions to crash on cold start with no runtime logs.

  // Required for monorepo: trace from repo root to include workspace packages
  outputFileTracingRoot: path.join(__dirname, '../../'),

  // sharp's native addon loads libvips dynamically. Include both packages:
  // tracing the addon alone leaves Linux functions unable to load the library.
  outputFileTracingIncludes: {
    '/api/properties/*/inspections/*/pdf': [
      './assets/fonts/Inter-Regular.ttf',
      './assets/fonts/Inter-LICENSE',
    ],
    '/api/**/*': [
      '../../node_modules/@img/sharp-linux-x64/**/*',
      '../../node_modules/@img/sharp-libvips-linux-x64/**/*',
      './node_modules/@img/sharp-linux-x64/**/*',
      './node_modules/@img/sharp-libvips-linux-x64/**/*',
    ],
  },

  // Exclude heavy packages from serverless function bundle to stay under 250MB
  outputFileTracingExcludes: {
    '*': [
      'node_modules/@swc/core-linux-x64-gnu',
      'node_modules/@swc/core-linux-x64-musl',
      'node_modules/@esbuild',
      'node_modules/esbuild',
      'node_modules/puppeteer',
      'node_modules/puppeteer-core',
      'node_modules/canvas',
      'node_modules/jsdom',
      'node_modules/@google-cloud',
      'node_modules/onnxruntime-node',
      'node_modules/typescript',
      'node_modules/webpack',
      'node_modules/terser',
    ],
  },

  poweredByHeader: false,

  // swcMinify is now default in Next.js 16, no need to specify

  typescript: {
    ignoreBuildErrors: false,
  },

  transpilePackages: [
    '@mintenance/auth',
    '@mintenance/shared',
    '@mintenance/types',
    '@mintenance/shared-ui',
    '@mintenance/design-tokens',
    '@mintenance/ai-core',
    '@mintenance/api-contracts',
    '@hookform/resolvers',
  ],

  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 2592000,
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      // Signed URLs from private buckets (job-storage, contractor-documents,
      // job-attachments). lib/api/job-storage.ts mints these via
      // createSignedUrl, and detail screens render them through next/image
      // — without this pattern the optimizer rejects the host and the
      // browser shows a broken-image placeholder even when the URL is valid.
      {
        protocol: 'https',
        hostname: '**.supabase.co',
        pathname: '/storage/v1/object/sign/**',
      },
      // Dev-only placeholder image hosts (audit S10): excluded from production
      // so the image optimizer isn't an abuse vector for arbitrary third-party
      // hosts in prod. ui-avatars is kept — it's a real avatar fallback.
      ...(process.env.NODE_ENV !== 'production'
        ? [
            { protocol: 'https', hostname: 'picsum.photos', pathname: '/**' },
            {
              protocol: 'https',
              hostname: 'images.unsplash.com',
              pathname: '/**',
            },
            {
              protocol: 'https',
              hostname: 'via.placeholder.com',
              pathname: '/**',
            },
          ]
        : []),
      { protocol: 'https', hostname: 'ui-avatars.com', pathname: '/api/**' },
    ],
  },

  compress: true,

  // Server external packages moved from experimental as per Next.js 16
  serverExternalPackages: [
    '@google-cloud/vision',
    '@google-cloud/storage',
    'onnxruntime-node',
    'sharp',
    'jsdom',
    'puppeteer',
    'puppeteer-core',
    'canvas',
    'pdf-parse',
    'argon2',
  ],

  experimental: {
    // 2026-05-02 audit follow-up (98% readiness step 8): the prior
    // `nodeMiddleware: true` flag was rejected as invalid by Next.js's
    // schema validator on this version. Per the 2026-02 platform note,
    // Proxy is now Node-by-default (Fluid Compute under the hood) and does
    // not accept a runtime override in its route configuration. The former
    // middleware runtime flag is intentionally absent.
    // Optimize imports for faster builds and smaller bundles
    optimizePackageImports: [
      '@mintenance/shared',
      '@mintenance/types',
      '@mintenance/shared-ui',
      'lucide-react',
      '@radix-ui/react-accordion',
      '@radix-ui/react-alert-dialog',
      '@radix-ui/react-checkbox',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-label',
      '@radix-ui/react-popover',
      '@radix-ui/react-radio-group',
      '@radix-ui/react-select',
      '@radix-ui/react-separator',
      '@radix-ui/react-switch',
      '@radix-ui/react-tabs',
      '@radix-ui/react-toast',
      '@radix-ui/react-tooltip',
      'recharts',
      'date-fns',
      'react-hook-form',
      '@tanstack/react-query',
      '@tremor/react',
      'framer-motion',
    ],
  },

  // Modularize imports for tree shaking.
  //
  // NOTE: `lucide-react` and `date-fns` are intentionally NOT listed here —
  // they are already in `experimental.optimizePackageImports` above, which
  // supersedes modularizeImports (per Next.js docs). Declaring a package in
  // BOTH double-transforms its imports: modularizeImports first rewrites
  // `import { Facebook } from 'lucide-react'` to the hardcoded deep path
  // `lucide-react/dist/esm/icons/facebook`, then optimizePackageImports
  // re-optimizes it. That conflict is build-cache-sensitive and resolves on
  // case-insensitive local filesystems but intermittently fails the strict
  // Linux resolver on Vercel ("Module not found" on the lucide-react import,
  // e.g. Footer2025.tsx). optimizePackageImports alone tree-shakes both
  // packages via their real entry points, so there is no bundle-size cost.
  // `@radix-ui/react-icons` stays here because it is not in
  // optimizePackageImports.
  modularizeImports: {
    '@radix-ui/react-icons': {
      transform: '@radix-ui/react-icons/dist/{{member}}',
    },
  },

  // Empty turbopack config to silence Next.js 16 warning
  // We're using webpack explicitly via --webpack flag
  turbopack: {},

  webpack: (config, { isServer, dev }) => {
    config.resolve.modules = [
      ...(config.resolve.modules || []),
      path.resolve(__dirname, '../../node_modules'),
      path.resolve(__dirname, 'node_modules'),
    ];

    // Resolve @mintenance packages from source for monorepo builds
    // This avoids needing pre-built dist/ directories
    // Subpath aliases must come before bare package aliases (webpack matches first hit)
    config.resolve.alias = {
      ...config.resolve.alias,
      '@mintenance/ai-core/types': path.resolve(
        __dirname,
        '../../packages/ai-core/src/types/index.ts'
      ),
      '@mintenance/design-tokens/src/unified-tokens': path.resolve(
        __dirname,
        '../../packages/design-tokens/src/unified-tokens.ts'
      ),
      // The bare '@mintenance/shared' alias below is a PREFIX match (no
      // trailing $), so without this entry the deep-link JSON subpath would
      // rewrite to .../shared/src/index.ts/deep-link-paths.json and fail
      // ("Module not found" — broke every CI `next build --webpack` since
      // 2026-07-21; Vercel's turbopack build ignores webpack() and passed).
      '@mintenance/shared/deep-link-paths.json': path.resolve(
        __dirname,
        '../../packages/shared/deep-link-paths.json'
      ),
      '@mintenance/shared/wall-scan': path.resolve(
        __dirname,
        '../../packages/shared/src/wall-scan'
      ),
      '@mintenance/types': path.resolve(
        __dirname,
        '../../packages/types/src/index.ts'
      ),
      '@mintenance/shared': path.resolve(
        __dirname,
        '../../packages/shared/src/index.ts'
      ),
      '@mintenance/auth': path.resolve(
        __dirname,
        '../../packages/auth/src/index.ts'
      ),
      '@mintenance/shared-ui': path.resolve(
        __dirname,
        '../../packages/shared-ui/src/index.ts'
      ),
      '@mintenance/design-tokens': path.resolve(
        __dirname,
        '../../packages/design-tokens/src/index.ts'
      ),
      '@mintenance/api-contracts': path.resolve(
        __dirname,
        '../../packages/api-contracts/src/index.ts'
      ),
      '@mintenance/ai-core': path.resolve(
        __dirname,
        '../../packages/ai-core/src/index.ts'
      ),
      'react-native': false,
      'react-native$': false,
      '@mintenance/shared-ui/dist/components/Card/Card.native': false,
      '@mintenance/shared-ui/dist/components/Button/Button.native': false,
      '@mintenance/shared-ui/dist/components/Input/Input.native': false,
      '@mintenance/shared-ui/dist/components/Badge/Badge.native': false,
      '@mintenance/shared-ui/src/components/Card/Card.native': false,
      '@mintenance/shared-ui/src/components/Button/Button.native': false,
      '@mintenance/shared-ui/src/components/Input/Input.native': false,
      '@mintenance/shared-ui/src/components/Badge/Badge.native': false,
      '@mintenance/shared-ui/dist/components/Card/Card':
        '@mintenance/shared-ui/dist/components/Card/Card.web',
      '@mintenance/shared-ui/dist/components/Button/Button':
        '@mintenance/shared-ui/dist/components/Button/Button.web',
      '@mintenance/shared-ui/dist/components/Input/Input':
        '@mintenance/shared-ui/dist/components/Input/Input.web',
      '@mintenance/shared-ui/dist/components/Badge/Badge':
        '@mintenance/shared-ui/dist/components/Badge/Badge.web',
      '@mintenance/shared-ui/src/components/Card/Card':
        '@mintenance/shared-ui/src/components/Card/Card.web',
      '@mintenance/shared-ui/src/components/Button/Button':
        '@mintenance/shared-ui/src/components/Button/Button.web',
      '@mintenance/shared-ui/src/components/Input/Input':
        '@mintenance/shared-ui/src/components/Input/Input.web',
      '@mintenance/shared-ui/src/components/Badge/Badge':
        '@mintenance/shared-ui/src/components/Badge/Badge.web',
    };

    config.resolve.extensions = [
      '.web.js',
      '.web.jsx',
      '.web.ts',
      '.web.tsx',
      ...config.resolve.extensions.filter((ext) => !ext.includes('native')),
    ];

    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
        child_process: false,
      };
    }

    config.externals = config.externals || [];
    // Always ignore react-native, both server and client
    config.externals.push('react-native');
    config.externals.push({ 'react-native': false });

    // Handle onnxruntime differently for server and client
    if (isServer) {
      // Externalize onnxruntime-node on server (native module)
      config.externals.push('onnxruntime-node');
      config.externals.push({
        'onnxruntime-node': 'commonjs onnxruntime-node',
      });
      // Externalize Google Cloud libraries on server
      config.externals.push('@google-cloud/vision');
      config.externals.push('@google-cloud/storage');
      // Externalize argon2 (optional password hashing library)
      config.externals.push('argon2');
      config.externals.push({ argon2: 'commonjs argon2' });
    } else {
      // Client-side: stub out server-only modules
      config.resolve.alias = {
        ...config.resolve.alias,
        'onnxruntime-node': false,
        '@google-cloud/vision': false,
        '@google-cloud/storage': false,
        argon2: false,
      };
    }

    if (!isServer) {
      config.externals.push('jsdom');
      config.externals.push({ jsdom: false });
    }

    // Optimize bundle splitting for production
    // Reduced maxAsyncRequests and maxInitialRequests to reduce chunk loading failures
    if (!dev && !isServer) {
      config.optimization = {
        ...config.optimization,
        runtimeChunk: 'single',
        moduleIds: 'deterministic',
        splitChunks: {
          chunks: 'all',
          // Reduced from 30 to 20 to minimize chunk loading errors
          maxAsyncRequests: 20,
          maxInitialRequests: 20,
          // Increased min sizes to create fewer, larger chunks
          minSize: 20000,
          maxSize: 244000,
          cacheGroups: {
            default: false,
            vendors: false,
            // Framework chunk
            framework: {
              name: 'framework',
              chunks: 'all',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|prop-types|use-sync-external-store)[\\/]/,
              priority: 40,
              enforce: true,
            },
            // Libraries chunk
            lib: {
              test(module) {
                return (
                  module.size() > 160000 &&
                  /node_modules[\\/]/.test(module.identifier())
                );
              },
              name(module) {
                const hash = require('crypto').createHash('sha1');
                hash.update(module.identifier());
                return `lib-${hash.digest('hex').substring(0, 8)}`;
              },
              priority: 30,
              minChunks: 1,
              reuseExistingChunk: true,
            },
            // Common chunk for shared modules
            commons: {
              name: 'commons',
              chunks: 'initial',
              minChunks: 2,
              priority: 20,
            },
            // Shared UI components
            shared: {
              name: 'shared',
              test: /[\\/]packages[\\/](shared|shared-ui|types|auth)[\\/]/,
              priority: 10,
              reuseExistingChunk: true,
            },
          },
        },
      };
    }

    // Use memory cache for both development and production
    // to avoid webpack configuration errors
    config.cache = {
      type: 'memory',
      maxGenerations: 1,
    };

    const webpack = require('webpack');
    config.plugins = config.plugins || [];
    config.plugins.push(
      new webpack.IgnorePlugin({ resourceRegExp: /^react-native$/ }),
      new webpack.IgnorePlugin({ resourceRegExp: /^react-native\/.*$/ }),
      new webpack.IgnorePlugin({
        resourceRegExp: /\.native\.(js|jsx|ts|tsx|d\.ts)$/,
      }),
      new webpack.IgnorePlugin({
        resourceRegExp:
          /Card\.native|Button\.native|Input\.native|Badge\.native/,
      }),
      new webpack.IgnorePlugin({
        resourceRegExp: /^react-native$/,
        contextRegExp: /node_modules/,
      }),
      ...(!isServer
        ? [
            new webpack.IgnorePlugin({ resourceRegExp: /^jsdom$/ }),
            new webpack.IgnorePlugin({ resourceRegExp: /^jsdom\/.*$/ }),
            new webpack.IgnorePlugin({ resourceRegExp: /^@google-cloud\/.*$/ }),
          ]
        : []),
      new webpack.IgnorePlugin({
        resourceRegExp: /usePlatform/,
        contextRegExp: /shared-ui/,
      }),
      new webpack.IgnorePlugin({ resourceRegExp: /react-native\/index\.js$/ })
    );

    // Add webpack bundle analyzer in production
    if (!dev && !isServer && process.env.ANALYZE === 'true') {
      const { BundleAnalyzerPlugin } = require('webpack-bundle-analyzer');
      config.plugins.push(
        new BundleAnalyzerPlugin({
          analyzerMode: 'static',
          reportFilename: './analyze.html',
          openAnalyzer: true,
        })
      );
    }

    return config;
  },

  /**
   * AUDIT_PUNCH_LIST P2 #59 (A2-P2-1) + #60 + #68 — moved 12
   * redirect-only stub pages out of `apps/web/app/` and into proper
   * next.config redirects. Each previously rendered a Next page just
   * to call `redirect()`, which costs a React render + adds to the
   * route count. Native `redirects()` returns a 308 at the edge with
   * no app-router work.
   *
   * `permanent: true` emits a 308 (preserves request method, signals
   * search engines to update). For routes that may legitimately come
   * back later (`/auth/*`, `/find-contractors`), use `permanent: false`
   * so we can revert without poisoning bookmarks.
   */
  async redirects() {
    return [
      {
        source: '/help/homeowner-guide',
        destination: '/for-homeowners',
        permanent: true,
      },
      {
        source: '/help/payments',
        destination: '/help/payments/how-payments-work',
        permanent: true,
      },
      // Auth aliases — pre-2025 layout used /auth/*. Keep as 307 (non-permanent)
      // so deep-linking from email templates doesn't get cached as 308 forever.
      { source: '/auth/login', destination: '/login', permanent: false },
      { source: '/auth/signup', destination: '/register', permanent: false },
      {
        source: '/auth/forgot-password',
        destination: '/forgot-password',
        permanent: false,
      },

      // Contractor area
      {
        source: '/contractor',
        destination: '/contractor/bid',
        permanent: false,
      },
      {
        source: '/contractor/contribute-training',
        destination: '/contractor/dashboard-enhanced',
        permanent: true,
      },
      {
        source: '/contractor/gallery',
        destination: '/contractor/profile',
        permanent: true,
      },
      {
        source: '/contractor/portfolio',
        destination: '/contractor/profile?tab=portfolio',
        permanent: true,
      },

      // Browse contractors (P2 #60)
      {
        source: '/find-contractors',
        destination: '/contractors',
        permanent: false,
      },

      // Admin aliases
      {
        source: '/admin/data-annotation',
        destination: '/admin/building-assessments',
        permanent: true,
      },

      // Marketing / pricing
      {
        source: '/subscription-plans',
        destination: '/pricing',
        permanent: true,
      },

      // Settings duplication (P2 #68)
      {
        source: '/payment-methods',
        destination: '/settings/payment-methods',
        permanent: true,
      },

      // Favorites — see archived `/favorites/page.tsx` rationale
      { source: '/favorites', destination: '/properties', permanent: true },
    ];
  },

  async headers() {
    const isDev = process.env.NODE_ENV === 'development';
    const baseHeaders = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-XSS-Protection', value: '1; mode=block' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      {
        key: 'Permissions-Policy',
        value:
          'geolocation=(self), camera=(), microphone=(), payment=(self "https://js.stripe.com")',
      },
    ];

    // CSP is handled by middleware.ts (supports nonce for authenticated routes)
    // Only add HSTS here (not CSP) to avoid duplicate/conflicting CSP headers
    if (!isDev) {
      baseHeaders.push({
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload',
      });
    }

    return [
      { source: '/:path*', headers: baseHeaders },
      // Only a full document load of the camera demo can request video.
      {
        source: '/try-mint-ai',
        headers: [
          {
            key: 'Permissions-Policy',
            value:
              'geolocation=(self), camera=(self), microphone=(), payment=(self "https://js.stripe.com")',
          },
        ],
      },
      {
        source: '/images/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=2592000, must-revalidate',
          },
        ],
      },
      {
        source: '/service-worker.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, must-revalidate',
          },
        ],
      },
    ];
  },
};

// Wrap with withSentryConfig so the build:
//   1. Uploads source maps to Sentry at build time (requires SENTRY_AUTH_TOKEN
//      at build time — set it in Vercel Env Vars for production/preview).
//   2. Injects the Sentry bundler plugins for automatic instrumentation.
//
// When SENTRY_AUTH_TOKEN / SENTRY_DSN are not set the wrapper silently
// skips source map upload, so this is safe for local dev and previews
// without Sentry configured.
//
// See: https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/
let exportedConfig = withBundleAnalyzer(nextConfig);
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { withSentryConfig } = require('@sentry/nextjs');
  exportedConfig = withSentryConfig(exportedConfig, {
    // Sentry org + project — set via env to avoid hard-coding. Fall back
    // to documented defaults so dev builds still work out of the box.
    org: process.env.SENTRY_ORG || 'mintenance',
    project: process.env.SENTRY_PROJECT || 'mintenance-web',

    // Auth token for source map upload. Required in CI; absent locally.
    authToken: process.env.SENTRY_AUTH_TOKEN,

    // Suppress Sentry CLI logs when not in CI (they're noisy locally).
    silent: !process.env.CI,

    // Upload source maps of our own code + framework code, but widen the
    // wrap to catch errors in vendored chunks too.
    widenClientFileUpload: true,

    // Do not inject the Sentry tunnel by default — it interacts with our
    // strict CSP in `middleware.ts` (nonce per request). Tunnel can be
    // enabled later if ad-blockers start swallowing Sentry events.
    tunnelRoute: undefined,

    // Hide source maps from the browser after upload (still sent to
    // Sentry). Reduces surface area for reverse engineering.
    hideSourceMaps: true,

    // Webpack-level options (Sentry v10 moved these under `webpack`).
    webpack: {
      // Auto-instrument Vercel cron functions once we add them.
      automaticVercelMonitors: true,
      // Tree-shake Sentry debug logging out of the production bundle
      // when no DSN is configured — avoids shipping dead code.
      treeshake: {
        removeDebugLogging:
          !process.env.SENTRY_DSN && !process.env.NEXT_PUBLIC_SENTRY_DSN,
      },
    },
  });
} catch (sentryWrapError) {
  // If @sentry/nextjs isn't installed (e.g. during a stripped-down CI
  // job) fall through to the non-wrapped config. Never let Sentry
  // integration break the build.
  // eslint-disable-next-line no-console
  console.warn(
    '[next.config.js] withSentryConfig unavailable, skipping Sentry build integration:',
    sentryWrapError && sentryWrapError.message
  );
}

module.exports = exportedConfig;
