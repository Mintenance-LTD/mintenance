/**
 * Environment Variable Validation
 *
 * This module validates all required environment variables at startup
 * to prevent runtime failures due to missing or invalid configuration.
 *
 * Uses Zod for runtime type checking and validation.
 * This is the SINGLE SOURCE OF TRUTH for environment variable validation.
 */

import { z } from 'zod';
import { logger } from '@mintenance/shared';

// Define the schema for environment variables
const envSchema = z.object({
  // Node environment
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),

  // JWT Configuration (CRITICAL)
  JWT_SECRET: z
    .string()
    .min(
      64,
      'JWT_SECRET must be at least 64 characters for production security'
    )
    .refine((val) => {
      // Reject known weak/placeholder patterns
      const weakPatterns = [
        'your-jwt-secret',
        'change-me',
        'placeholder',
        'secret123',
        'development',
        'test-jwt',
        /^(.)\1{10,}$/, // Repeated characters like 'aaaaaaaaaa'
      ];
      const lowerVal = val.toLowerCase();
      for (const pattern of weakPatterns) {
        if (typeof pattern === 'string') {
          if (lowerVal.includes(pattern)) return false;
        } else if (pattern.test(val)) {
          return false;
        }
      }
      return true;
    }, 'JWT_SECRET appears to be a weak or placeholder value - use a cryptographically secure random string')
    .refine((val) => {
      // Check for minimum entropy (at least 3 different character classes)
      const hasLower = /[a-z]/.test(val);
      const hasUpper = /[A-Z]/.test(val);
      const hasNumber = /[0-9]/.test(val);
      const hasSpecial = /[^a-zA-Z0-9]/.test(val);
      const charClasses = [hasLower, hasUpper, hasNumber, hasSpecial].filter(
        Boolean
      ).length;
      return charClasses >= 3;
    }, 'JWT_SECRET must contain at least 3 character classes (lowercase, uppercase, numbers, special characters)')
    .describe('Secret key for JWT signing - must be strong and random'),

  // Supabase Configuration (CRITICAL)
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .url('NEXT_PUBLIC_SUPABASE_URL must be a valid URL')
    .describe('Supabase project URL'),

  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .min(1, 'NEXT_PUBLIC_SUPABASE_ANON_KEY is required')
    .describe('Supabase anonymous key - required for client-side auth'),

  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .min(1, 'SUPABASE_SERVICE_ROLE_KEY is required')
    .describe('Supabase service role key - server-side only'),

  // Security Secrets (CRITICAL)
  ENCRYPTION_MASTER_KEY: z
    .string()
    .min(
      32,
      'ENCRYPTION_MASTER_KEY must be at least 32 characters (hex-encoded 16+ bytes)'
    )
    .optional()
    .describe(
      'Master key for PII field encryption - required if encryption features are used'
    ),

  CSRF_SECRET: z
    .string()
    .min(32, 'CSRF_SECRET must be at least 32 characters')
    .optional()
    .describe('Secret for CSRF token generation - required in production'),

  // Stripe Configuration (CRITICAL)
  STRIPE_SECRET_KEY: z
    .string()
    .regex(
      /^sk_(test|live)_/,
      'STRIPE_SECRET_KEY must start with sk_test_ or sk_live_'
    )
    .describe('Stripe secret key - server-side only'),

  // 2026-06-03: optional at the schema level. Only the Stripe webhook routes
  // need this secret, and they already reject cleanly at request time when it
  // is missing (lib/services/stripe-webhook/stripe-webhook-service.ts +
  // app/api/webhooks/stripe/services/signature-verifier.ts validateConfiguration()).
  // Previously it was `.required()`, so a missing webhook secret threw at
  // module-import time and 500'd EVERY route that transitively imports lib/env
  // (e.g. /api/jobs/[id]). A production warning is emitted below instead.
  STRIPE_WEBHOOK_SECRET: z
    .string()
    .regex(/^whsec_/, 'STRIPE_WEBHOOK_SECRET must start with whsec_')
    .optional()
    .describe(
      'Stripe webhook signing secret (required only by webhook routes)'
    ),

  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z
    .string()
    .regex(/^pk_(test|live)_/, 'Must start with pk_test_ or pk_live_')
    .describe('Stripe publishable key - client-side'),

  // AI Service Configuration (REQUIRED for AI features)
  OPENAI_API_KEY: z
    .string()
    .min(1, 'OPENAI_API_KEY is required for AI assessment features')
    .refine(
      (val) => val.startsWith('sk-') || val.startsWith('sk-proj-'),
      'OPENAI_API_KEY must start with sk- or sk-proj-'
    )
    .optional()
    .describe(
      'OpenAI API key for GPT-4 Vision and embeddings (server-side only)'
    ),

  // Roboflow Configuration (OPTIONAL but recommended)
  ROBOFLOW_API_KEY: z
    .string()
    .optional()
    .describe('Roboflow API key for building damage detection'),

  ROBOFLOW_MODEL_ID: z
    .string()
    .default('building-defect-detection-7-ks0im')
    .describe('Roboflow model ID (Building Defect Detection 7)'),

  ROBOFLOW_MODEL_VERSION: z
    .string()
    .default('4')
    .describe(
      'Roboflow model version; use 4 for Building Defect Detection 7 4 (YOLOv11 Accurate)'
    ),

  ROBOFLOW_TIMEOUT_MS: z
    .string()
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().positive())
    .prefault('10000')
    .describe('Roboflow API timeout in milliseconds'),

  // Google Maps (REQUIRED for location features)
  GOOGLE_MAPS_API_KEY: z
    .string()
    .optional()
    .describe('Google Maps API key for geocoding and map display'),

  // AWS Configuration (OPTIONAL)
  AWS_ACCESS_KEY_ID: z
    .string()
    .optional()
    .describe('AWS access key for Rekognition'),
  AWS_SECRET_ACCESS_KEY: z.string().optional().describe('AWS secret key'),
  AWS_REGION: z.string().default('us-east-1').optional().describe('AWS region'),

  // Google Cloud (OPTIONAL)
  GOOGLE_CLOUD_API_KEY: z
    .string()
    .optional()
    .describe('Google Cloud API key for Vision API'),

  GOOGLE_APPLICATION_CREDENTIALS: z
    .string()
    .optional()
    .describe(
      'Path to Google Cloud service-account JSON (used by Vision/Storage clients)'
    ),

  // Redis Configuration (REQUIRED IN PRODUCTION)
  UPSTASH_REDIS_REST_URL: z
    .string()
    .url()
    .optional()
    .describe('Upstash Redis URL for rate limiting'),

  UPSTASH_REDIS_REST_TOKEN: z
    .string()
    .optional()
    .describe('Upstash Redis token'),

  // Sentry error tracking (OPTIONAL — the SDK no-ops when unset).
  // Set NEXT_PUBLIC_SENTRY_DSN in Vercel to enable browser + server
  // error capture via instrumentation-client.ts and sentry.server.config.ts
  // at the apps/web root.
  SENTRY_DSN: z
    .string()
    .url()
    .optional()
    .describe('Sentry DSN for server-side error tracking'),

  NEXT_PUBLIC_SENTRY_DSN: z
    .string()
    .url()
    .optional()
    .describe(
      'Sentry DSN for client-side error tracking (browser bundle). May be the same as SENTRY_DSN.'
    ),

  // Sentry build-time source map upload — only required in CI.
  // Local dev and Vercel preview builds without these set will skip
  // source map upload but everything else works.
  SENTRY_AUTH_TOKEN: z
    .string()
    .optional()
    .describe('Sentry auth token for source map upload at build time'),

  SENTRY_ORG: z
    .string()
    .optional()
    .describe('Sentry organization slug (used by withSentryConfig)'),

  SENTRY_PROJECT: z
    .string()
    .optional()
    .describe('Sentry project slug (used by withSentryConfig)'),

  NEXT_PUBLIC_APP_URL: z
    .string()
    .url()
    .optional()
    .describe('Application public URL'),

  // Twilio Verify Configuration (OPTIONAL - fallback for SMS)
  TWILIO_ACCOUNT_SID: z
    .string()
    .regex(/^AC/, 'TWILIO_ACCOUNT_SID must start with AC')
    .optional()
    .describe('Twilio Account SID for Verify service fallback'),

  TWILIO_AUTH_TOKEN: z
    .string()
    .min(1)
    .optional()
    .describe('Twilio Auth Token for Verify service fallback'),

  TWILIO_VERIFY_SERVICE_SID: z
    .string()
    .regex(/^VA/, 'TWILIO_VERIFY_SERVICE_SID must start with VA')
    .optional()
    .describe('Twilio Verify Service SID for SMS fallback'),

  // Sprint 7 (5.4): email provider keys moved from direct process.env
  // reads in EmailService. Priority: Brevo > SendGrid > Resend. All optional
  // so a missing config degrades gracefully to "email provider not
  // configured" instead of throwing at import time.
  BREVO_API_KEY: z
    .string()
    .optional()
    .describe('Brevo API key for email (free tier: 300/day)'),
  SENDGRID_API_KEY: z
    .string()
    .optional()
    .describe('SendGrid API key for email (second priority after Brevo)'),
  RESEND_API_KEY: z
    .string()
    .optional()
    .describe('Resend API key for email (third priority)'),
  EMAIL_FROM: z
    .string()
    .email()
    .default('noreply@mintenance.co.uk')
    .describe('Default from address for outbound email'),
  EMAIL_FROM_NAME: z
    .string()
    .default('Mintenance ltd')
    .describe('Default from name for outbound email'),

  // Sprint 7 (5.4): AI service env reads moved from UnifiedAIService.
  // API_TIMEOUT_MS guards slow provider responses from blocking request
  // threads. Default 30s matches the existing hardcoded fallback.
  AI_API_TIMEOUT_MS: z
    .string()
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().positive())
    .prefault('30000')
    .describe('Timeout (ms) for outbound AI service HTTP calls'),

  // Sprint 5 (1.9 follow-up): per-user AI spend cap. Enforced in
  // lib/ai/cost-budget before invoking models; fallback model attempted
  // when over. Expressed in USD to match provider invoicing.
  AI_COST_CAP_USD: z
    .string()
    .transform((val) => parseFloat(val))
    .pipe(z.number().nonnegative())
    .prefault('5')
    .describe('Per-user daily AI spend cap in USD'),
});

// Type inference from schema
type Env = z.infer<typeof envSchema>;

/**
 * Validate environment variables
 * Throws an error with detailed information if validation fails
 * In test mode, uses relaxed validation with safe defaults
 */
function validateEnv(): Env {
  try {
    // During `next build`, env vars may not be available on the build machine.
    // Provide safe defaults so module-level imports don't throw.
    const isBuildTime =
      process.env.NEXT_PHASE === 'phase-production-build' ||
      process.env.NEXT_PHASE === 'phase-development-build';

    // During next build, env vars are not available on the build server.
    // Return safe placeholder defaults — no real operations run during build.
    if (isBuildTime) {
      return {
        NODE_ENV: (process.env.NODE_ENV || 'production') as
          'production' | 'development' | 'test',
        JWT_SECRET:
          process.env.JWT_SECRET ||
          'Build_Phase_Placeholder_Secret_0123456789_ABCDEFGHIJ_klmnopqrstuvwxyz!@#',
        NEXT_PUBLIC_SUPABASE_URL:
          process.env.NEXT_PUBLIC_SUPABASE_URL ||
          'https://placeholder.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY:
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key',
        SUPABASE_SERVICE_ROLE_KEY:
          process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder',
        STRIPE_SECRET_KEY:
          process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder',
        STRIPE_WEBHOOK_SECRET:
          process.env.STRIPE_WEBHOOK_SECRET || 'whsec_placeholder',
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
          process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
          'pk_test_placeholder',
        ROBOFLOW_MODEL_ID:
          process.env.ROBOFLOW_MODEL_ID || 'building-defect-detection-7-ks0im',
        ROBOFLOW_MODEL_VERSION: process.env.ROBOFLOW_MODEL_VERSION || '4',
        ROBOFLOW_TIMEOUT_MS: parseInt(
          process.env.ROBOFLOW_TIMEOUT_MS || '10000',
          10
        ),
      } as Env;
    }

    // In test mode, use safeParse and provide defaults for missing values
    if (process.env.NODE_ENV === 'test') {
      const result = envSchema.safeParse(process.env);
      if (!result.success) {
        // Return with safe test defaults instead of throwing
        logger.warn('Using test environment defaults', {
          service: 'env-validation',
        });
      }
      // Use parsed values if available, otherwise the schema will use defaults
      const parsed = result.success
        ? result.data
        : envSchema.parse({
            ...process.env,
            // Provide minimal defaults for test mode
            JWT_SECRET:
              process.env.JWT_SECRET ||
              'Test_JWT_Secret_1234567890_abcdefghij_KLMNOPQRSTUVWXYZ!@#$%^&*',
            NEXT_PUBLIC_SUPABASE_URL:
              process.env.NEXT_PUBLIC_SUPABASE_URL ||
              'https://test.supabase.co',
            NEXT_PUBLIC_SUPABASE_ANON_KEY:
              process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'test-anon-key',
            SUPABASE_SERVICE_ROLE_KEY:
              process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key',
            STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || 'sk_test_mock',
            STRIPE_WEBHOOK_SECRET:
              process.env.STRIPE_WEBHOOK_SECRET || 'whsec_mock',
            NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
              process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || 'pk_test_mock',
          });
      logger.info('Environment variables validated successfully (test mode)', {
        service: 'env-validation',
      });
      return parsed;
    }

    const parsed = envSchema.parse(process.env);

    // Additional runtime checks

    // AUDIT FIX: Reject live Stripe keys in non-production environments.
    // This prevents accidental real charges during local development.
    if (parsed.NODE_ENV !== 'production') {
      if (parsed.STRIPE_SECRET_KEY.startsWith('sk_live_')) {
        throw new Error(
          'SECURITY: Live Stripe secret key (sk_live_) detected in non-production environment. ' +
            'Use sk_test_ keys for development/testing. ' +
            'Update STRIPE_SECRET_KEY in your .env.local file.'
        );
      }
      const pubKey = parsed.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
      if (pubKey && pubKey.startsWith('pk_live_')) {
        throw new Error(
          'SECURITY: Live Stripe publishable key (pk_live_) detected in non-production environment. ' +
            'Use pk_test_ keys for development/testing. ' +
            'Update NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY in your .env.local file.'
        );
      }
    }

    if (parsed.NODE_ENV === 'production') {
      // In production, ensure we're using live keys
      if (parsed.STRIPE_SECRET_KEY.startsWith('sk_test_')) {
        logger.warn('Using Stripe test key in production', {
          service: 'env-validation',
        });
      }

      // Ensure Redis is configured in production (skip during build)
      // During build, Next.js may not have all env vars, so we only validate at runtime
      const isBuildTime =
        process.env.NEXT_PHASE === 'phase-production-build' ||
        process.env.NEXT_PHASE === 'phase-development-build';

      const isProdRuntime =
        !isBuildTime && process.env.NODE_ENV === 'production';
      if (!parsed.ENCRYPTION_MASTER_KEY) {
        if (isProdRuntime)
          throw new Error('ENCRYPTION_MASTER_KEY is required in production.');
        logger.warn(
          'ENCRYPTION_MASTER_KEY not configured — PII encryption will fail at runtime',
          { service: 'env-validation' }
        );
      }
      if (!parsed.CSRF_SECRET) {
        if (isProdRuntime)
          throw new Error('CSRF_SECRET is required in production.');
        logger.warn(
          'CSRF_SECRET not configured — CSRF protection may not work correctly',
          { service: 'env-validation' }
        );
      }

      if (
        !isBuildTime &&
        (!parsed.UPSTASH_REDIS_REST_URL || !parsed.UPSTASH_REDIS_REST_TOKEN)
      ) {
        logger.warn(
          'Redis not configured — rate limiting will use in-memory fallback',
          {
            service: 'env-validation',
          }
        );
      }

      // Stripe webhooks can't be verified without the signing secret, but a
      // missing secret must NOT crash unrelated routes — warn loudly instead.
      if (!parsed.STRIPE_WEBHOOK_SECRET) {
        logger.warn(
          'STRIPE_WEBHOOK_SECRET not configured — Stripe webhook delivery will be rejected at request time',
          { service: 'env-validation' }
        );
      }

      // Warn if AI features are disabled in production
      if (!parsed.OPENAI_API_KEY) {
        logger.warn(
          'AI assessment features will be disabled - OPENAI_API_KEY not configured',
          {
            service: 'env-validation',
          }
        );
      }

      if (!parsed.GOOGLE_MAPS_API_KEY) {
        logger.warn(
          'Google Maps features may be limited - GOOGLE_MAPS_API_KEY not configured',
          {
            service: 'env-validation',
          }
        );
      }
    }

    return parsed;
  } catch (error) {
    if (error instanceof z.ZodError) {
      // Format validation errors for easy debugging
      const errorMessages = error.issues
        .map((err) => {
          const path = err.path.join('.') || 'unknown';
          return `  - ${path}: ${err.message}`;
        })
        .join('\n');

      const fullErrorMessage = [
        '',
        '❌ Environment variable validation failed:',
        errorMessages,
        '',
        '📋 Please check your .env file and ensure all required variables are set.',
        '   See .env.example for reference.',
        '',
        'Required variables:',
        '  - JWT_SECRET (min 64 characters)',
        '  - NEXT_PUBLIC_SUPABASE_URL (valid URL)',
        '  - SUPABASE_SERVICE_ROLE_KEY',
        '  - STRIPE_SECRET_KEY (must start with sk_test_ or sk_live_)',
        '  - NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY (must start with pk_test_ or pk_live_)',
        '',
        'Production-only required variables:',
        '  - UPSTASH_REDIS_REST_URL',
        '  - UPSTASH_REDIS_REST_TOKEN',
        '',
        'Recommended variables:',
        '  - STRIPE_WEBHOOK_SECRET (whsec_…; required only for Stripe webhook delivery)',
        '  - OPENAI_API_KEY (for AI features)',
        '  - ROBOFLOW_API_KEY (for damage detection)',
        '  - GOOGLE_MAPS_API_KEY (for location services)',
        '',
      ].join('\n');

      // Write to stderr synchronously to ensure it's captured
      process.stderr.write(fullErrorMessage);

      // 2026-04-22: on Vercel Preview (pull-request + branch deploys),
      // critical secrets are frequently missing or placeholder —
      // e.g. a fresh branch before `vercel env pull` was run, or a
      // preview that inherits partial config. Before this fail-soft
      // path, env.ts threw at module init, which cascaded:
      //   auth-manager imports env.ts → throws → route fails to load
      //   → Next.js serves HTML 500 error page → mobile/web clients
      //   get "Invalid response format" instead of a JSON error.
      //
      // On preview runtime we swallow the throw and return a
      // placeholder Env object. Routes that try to do real work
      // (e.g. sign JWTs) will still fail, but they'll fail through
      // `withApiHandler` with proper JSON and status codes, and the
      // loud stderr log above + Sentry event tell ops exactly what's
      // missing. Production is unchanged — real missing vars should
      // still page ops.
      const isPreview = process.env.VERCEL_ENV === 'preview';
      const isRealProduction =
        process.env.NODE_ENV === 'production' && !isPreview;

      if (!isRealProduction) {
        try {
          logger.error('Environment validation failed (fail-soft)', undefined, {
            service: 'env-validation',
            vercelEnv: process.env.VERCEL_ENV || 'unknown',
            issues: error.issues.map((e) => ({
              path: e.path.join('.'),
              message: e.message,
            })),
          });
        } catch {
          // Logger itself may depend on env; swallow so we still boot.
        }
        return {
          NODE_ENV: (process.env.NODE_ENV || 'production') as
            'production' | 'development' | 'test',
          JWT_SECRET:
            process.env.JWT_SECRET ||
            'Preview_Fallback_Secret_0123456789_ABCDEFGHIJ_klmnopqrstuvwxyz!@#',
          NEXT_PUBLIC_SUPABASE_URL:
            process.env.NEXT_PUBLIC_SUPABASE_URL ||
            'https://preview-placeholder.supabase.co',
          NEXT_PUBLIC_SUPABASE_ANON_KEY:
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
            'preview-placeholder-anon-key',
          SUPABASE_SERVICE_ROLE_KEY:
            process.env.SUPABASE_SERVICE_ROLE_KEY ||
            'preview-placeholder-service-key',
          // Leave payment credentials absent when the preview is incomplete.
          // A placeholder must never be used to verify a webhook signature.
          STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || '',
          STRIPE_WEBHOOK_SECRET:
            process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')
              ? process.env.STRIPE_WEBHOOK_SECRET
              : undefined,
          NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
            process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '',
          ROBOFLOW_MODEL_ID:
            process.env.ROBOFLOW_MODEL_ID ||
            'building-defect-detection-7-ks0im',
          ROBOFLOW_MODEL_VERSION: process.env.ROBOFLOW_MODEL_VERSION || '4',
          ROBOFLOW_TIMEOUT_MS: parseInt(
            process.env.ROBOFLOW_TIMEOUT_MS || '10000',
            10
          ),
          AI_API_TIMEOUT_MS: parseInt(
            process.env.AI_API_TIMEOUT_MS || '30000',
            10
          ),
          AI_COST_CAP_USD: parseFloat(process.env.AI_COST_CAP_USD || '5'),
        } as Env;
      }

      throw new Error(fullErrorMessage);
    }

    throw error;
  }
}

/**
 * Validated environment variables
 * This will throw an error at module import time if validation fails
 */
export const env = validateEnv();

/**
 * Helper function to check if running in production
 */
export function isProduction(): boolean {
  return env.NODE_ENV === 'production';
}

/**
 * Helper function to check if running in development
 */
export function isDevelopment(): boolean {
  return env.NODE_ENV === 'development';
}

/**
 * Helper function to check if running in test
 */
export function isTest(): boolean {
  return env.NODE_ENV === 'test';
}

/**
 * Get the application URL safely.
 * In production, throws if NEXT_PUBLIC_APP_URL is not configured.
 * In development/test, falls back to http://localhost:3000.
 */
export function getAppUrl(): string {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (url) return url;

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'NEXT_PUBLIC_APP_URL is required in production. Set it in your Vercel environment variables.'
    );
  }

  return 'http://localhost:3000';
}

// Log successful validation in development
if (isDevelopment()) {
  logger.info('Environment variables validated successfully', {
    service: 'env-validation',
  });
}
