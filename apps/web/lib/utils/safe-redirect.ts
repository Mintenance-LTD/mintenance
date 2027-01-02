/**
 * Open-redirect defense.
 *
 * Any client-side `router.push(searchParams.get('redirect') ?? ...)` call
 * is an open-redirect sink unless the destination is explicitly allowlisted.
 * Without this guard, an attacker can phish a user onto
 * `/login?redirect=https://evil.example/phish` (or, more insidiously,
 * `//evil.example` or `javascript:...`) and the app will happily
 * forward them after login.
 *
 * Trust rules (all must pass):
 *   1. URL parses (relative to current window origin).
 *   2. Resolved origin === current window.location.origin (same-origin).
 *   3. Raw input does NOT start with `//` or `/\` (protocol-relative
 *      tricks that coerce to a different origin in some browsers).
 *   4. Pathname begins with one of the explicit allowlisted prefixes.
 *
 * This is a CLIENT-SIDE helper — it reads `window.location.origin`, so
 * it must only be called from `'use client'` components.
 */

const ALLOWED_PATH_PREFIXES = [
  '/dashboard',
  '/disputes',
  '/contractor',
  '/jobs',
  '/profile',
  '/settings',
  '/checkout',
  '/favorites',
  '/notifications',
  '/messages',
  '/video-calls',
  '/admin',
] as const;
const UUID_PATH_SEGMENT =
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PROPERTY_RECORD_PATH = new RegExp(
  `^/properties/${UUID_PATH_SEGMENT}/(?:inspections|tenancies|repairs)/${UUID_PATH_SEGMENT}$`,
  'i'
);

const TENANT_REPORT_PATH = new RegExp(
  `^/maintenance/reports/${UUID_PATH_SEGMENT}$`,
  'i'
);

export function isAllowedRedirect(url: string | null | undefined): boolean {
  if (!url) return false;

  // Block protocol-relative + backslash variants before URL parsing,
  // because `new URL('//evil.com', 'https://mintenance.co.uk')` resolves
  // to `https://evil.com` — i.e. cross-origin.
  if (url.startsWith('//') || url.startsWith('/\\')) return false;

  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin !== window.location.origin) return false;
    if (
      PROPERTY_RECORD_PATH.test(parsed.pathname) ||
      TENANT_REPORT_PATH.test(parsed.pathname)
    )
      return true;
    if (
      [
        '/account/help',
        '/register/invitation',
        '/properties/invitations',
        '/properties',
        '/agency',
        '/properties/work-queue',
        '/landlord/reports',
        '/landlord/reporting-links',
        '/maintenance/emergencies',
        '/portfolio',
        '/accept-invite',
        '/getting-started',
        '/onboarding/homeowner',
      ].includes(parsed.pathname)
    )
      return true;
    if (
      /^\/tenant\/properties\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        parsed.pathname
      )
    )
      return true;
    return ALLOWED_PATH_PREFIXES.some((p) => parsed.pathname.startsWith(p));
  } catch {
    return false;
  }
}

/**
 * Convenience: return `url` if it passes `isAllowedRedirect`, else `fallback`.
 */
export function safeRedirect(
  url: string | null | undefined,
  fallback: string
): string {
  return isAllowedRedirect(url) ? (url as string) : fallback;
}
