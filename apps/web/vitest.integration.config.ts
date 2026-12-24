import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import path from 'path';

/**
 * Vitest config for REAL-DB integration tests in __tests__/integration-real/**.
 *
 * Differs from the default `vitest.config.ts` in three load-bearing ways:
 *   1. `environment: 'node'` — these tests have no DOM and need the
 *      Node fetch / TLS stack for `@supabase/supabase-js`.
 *   2. **No setupFiles.** The default `test/setup.ts` mocks
 *      `@supabase/supabase-js` and `@/lib/api/supabaseServer`, which would
 *      silently make these tests hit mocks instead of the real DB —
 *      defeating the whole point.
 *   3. Only includes `__tests__/integration-real/**`. The default config
 *      excludes that directory; this config exclusively targets it.
 *
 * Prerequisites:
 *   - Local Supabase running at http://localhost:54321 (`supabase start`)
 *   - `INTEGRATION_TESTS=1` in env (the wrapper at scripts/run-integration-tests.js
 *     sets this; the workflow at .github/workflows/integration-tests.yml runs the
 *     wrapper).
 *
 * See docs/TESTING_INTEGRATION.md for the full guide.
 */
export default defineConfig({
  plugins: [tsconfigPaths({ projects: ['./tsconfig.json'] })],
  test: {
    environment: 'node',
    // All suites share one local database and auth service. Avoid exhausting
    // its small connection pool or racing fixtures across test files.
    fileParallelism: false,
    globals: true,

    // Only the real-DB integration tests. The default unit/integration
    // config excludes this directory.
    include: ['__tests__/integration-real/**/*.{test,spec}.{ts,tsx}'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/build/**',
      '**/coverage/**',
    ],

    // Real-DB tests: no shared setup, no mock reset (we don't use mocks here).
    // Crucially, do NOT load test/setup.ts — it mocks @supabase/supabase-js.
    setupFiles: [],
    clearMocks: false,
    restoreMocks: false,
    mockReset: false,

    // Real DB roundtrips + Supabase auth signup are slower than mocks.
    testTimeout: 30000,
    hookTimeout: 60000,

    reporters: ['verbose'],
  },

  resolve: {
    alias: [
      ...(process.env.PAYMENT_SANDBOX_TESTS === '1'
        ? [{
            find: /^@\/lib\/stripe$/,
            replacement: path.resolve(__dirname, 'test/integration/isolated-stripe.ts'),
          }]
        : []),
      { find: '@', replacement: path.resolve(__dirname, './') },
      { find: '@mintenance/types', replacement: path.resolve(__dirname, '../../packages/types/src') },
      { find: '@mintenance/auth', replacement: path.resolve(__dirname, '../../packages/auth/src') },
      { find: '@mintenance/shared', replacement: path.resolve(__dirname, '../../packages/shared/src') },
    ],
  },
});
