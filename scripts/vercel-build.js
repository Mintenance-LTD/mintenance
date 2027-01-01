// Build script for Vercel — replaces bash to avoid CRLF issues on Windows
// Uses execSync with hardcoded commands only (no user input, no injection risk)
const { execSync } = require('child_process');

function run(cmd, opts = {}) {
  console.log(`> ${cmd}`);
  try {
    execSync(cmd, { stdio: 'inherit', cwd: opts.cwd, env: opts.env });
  } catch (e) {
    if (opts.allowFailure) {
      console.log(`WARN: "${cmd}" failed (non-fatal)`);
    } else {
      process.exit(e.status || 1);
    }
  }
}

console.log('=== Mintenance Build ===');
console.log(`Node.js ${process.version}`);
if (process.env.MINTENANCE_QA_PREVIEW === 'true') {
  const env = process.env;
  if (
    env.VERCEL_ENV !== 'preview' ||
    env.REQUIRE_SCHEMA_CHECK !== 'true' ||
    env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') !==
      'https://mintenance-native-qa-mintenance.vercel.app' ||
    env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') !==
      'https://pzothyoipifjwnypzcuv.supabase.co' ||
    !env.STRIPE_SECRET_KEY?.startsWith('sk_test_') ||
    !env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_')
  ) {
    throw new Error(
      'QA preview requires the staging project and Stripe test keys'
    );
  }
  console.log('QA target and Stripe test mode verified');
  if (env.QA_STRIPE_PREFLIGHT === 'true') {
    run('node scripts/readiness/verify-qa-stripe.cjs');
  }
}
// Git deployments run independently of the GitHub production preflight.
if (process.env.VERCEL_ENV === 'production') {
  run('node scripts/ci/verify-hosted-auth.cjs');
}
// npm ci deliberately disables lifecycle scripts via .npmrc. Apply the
// reviewed dependency mitigations explicitly before any package or app build.
console.log('=== Applying verified dependency security patches ===');
run('node scripts/apply-security-patches.cjs');
console.log('=== Verifying database release prerequisites ===');
run('node scripts/check-release-migrations.cjs');
console.log('=== Cleaning stale dist directories ===');
run(
  'rm -rf packages/shared/dist packages/shared/tsconfig.tsbuildinfo packages/types/dist packages/types/tsconfig.tsbuildinfo packages/api-contracts/dist packages/api-contracts/tsconfig.tsbuildinfo packages/api-client/dist packages/api-client/tsconfig.tsbuildinfo packages/auth/dist packages/auth/tsconfig.tsbuildinfo packages/design-tokens/dist packages/design-tokens/tsconfig.tsbuildinfo packages/security/dist packages/security/tsconfig.tsbuildinfo packages/shared-ui/dist packages/shared-ui/tsconfig.tsbuildinfo',
  { allowFailure: true }
);
console.log('=== Building shared packages ===');
run('npm run build --workspace=packages/shared --if-present');
run('npm run build --workspace=packages/types --if-present');
run('npm run build --workspace=packages/api-contracts --if-present');
run('npm run build --workspace=packages/api-client --if-present');
run('npm run build --workspace=packages/auth --if-present');
run('npm run build --workspace=packages/design-tokens --if-present');
run('npm run build --workspace=packages/security --if-present');
run('npm run build --workspace=packages/shared-ui --if-present');

// Only an explicit QA build may exercise a temporary Auth account.
// Credentials stay on the builder. The normal web bundle contains no QA routes.
if (
  process.env.MINTENANCE_QA_PREVIEW === 'true' &&
  process.env.QA_HOSTED_CHECKS === 'true'
) {
  run('node scripts/readiness/review-staging-payments.cjs');
  run(
    'npx tsx ../../scripts/db-tests/password-guard-hosted.cts --isolated-staging',
    {
      cwd: 'apps/web',
    }
  );
}

console.log('=== Copying public assets for Vercel ===');
run('cp -r apps/web/public ./public');

console.log('=== Type-checking web app ===');
run('npx tsc --noEmit', { cwd: 'apps/web' });

console.log('=== Linting web app ===');
run('npx eslint . --max-warnings 804', {
  cwd: 'apps/web',
});

console.log('=== Building Next.js app ===');
// Git deployments build independently of GitHub Actions. These checks must
// fail here too, before Vercel can publish a build with failed web tests.
console.log('=== Checking internal links ===');
run('npx tsx scripts/check-internal-links.ts');
console.log('=== Testing web app ===');
// Mock-based unit tests must not inherit provider credentials, deployment
// feature flags or backend URLs. Their setup supplies synthetic configuration.
// Keep only process-launch essentials; Next compilation still inherits the
// original environment below.
const testEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    /^(PATH|HOME|USERPROFILE|SYSTEMROOT|COMSPEC|TMPDIR|TMP|TEMP|CI)$/i.test(
      name
    )
  )
);
run('npx vitest run --maxWorkers=2', {
  cwd: 'apps/web',
  env: { ...testEnvironment, NODE_ENV: 'test' },
});
console.log('=== Building Next.js app ===');
run('npx next build', { cwd: 'apps/web' });
