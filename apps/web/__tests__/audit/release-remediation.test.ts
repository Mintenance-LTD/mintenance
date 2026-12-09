import { describe, expect, it, vi } from 'vitest';
import { generateJWT, verifyJWT } from '@mintenance/auth';
import { isLiveWebSession } from '@/lib/auth/web-session-profile';
import {
  accountHelpHref,
  accountHelpReturnPath,
} from '@/lib/support/account-help';
import {
  hasMarketplaceVerification,
  marketplaceArea,
  marketplaceCoordinate,
} from '@/lib/services/jobs/marketplace-privacy';

vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { deleted_at: null, tokens_revoked_at: null },
          }),
        }),
      }),
    }),
  },
}));

describe('release audit boundaries', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const secret = 'this-is-a-local-synthetic-secret-for-jwt-tests-only';
  const email = 'staff@example.test';

  it('accepts a staff web session only with signed second-factor proof', async () => {
    const passwordOnly = await verifyJWT(
      await generateJWT({ id, email, role: 'admin' }, secret),
      secret
    );
    const approved = await verifyJWT(
      await generateJWT({ id, email, role: 'admin', adminMfa: true }, secret),
      secret
    );
    expect(passwordOnly).toBeTruthy();
    expect(await isLiveWebSession(passwordOnly!)).toBe(false);
    expect(await isLiveWebSession(approved!)).toBe(true);
  });

  it.each(['homeowner', 'contractor'])(
    'keeps standard sessions active for %s',
    async (role) => {
      const session = await verifyJWT(
        await generateJWT({ id, email, role }, secret),
        secret
      );
      expect(await isLiveWebSession(session!)).toBe(true);
    }
  );

  it('checks marketplace verification and limits location to a district and approximate coordinates', () => {
    expect(hasMarketplaceVerification({ verification_status: 'pending' })).toBe(
      false
    );
    expect(
      hasMarketplaceVerification({ verification_status: 'verified' })
    ).toBe(true);
    expect(hasMarketplaceVerification({ admin_verified: true })).toBe(true);
    expect(marketplaceCoordinate(51.5147)).toBe(51.51);
    expect(marketplaceCoordinate(-0.127913)).toBe(-0.13);
    expect(marketplaceArea('SW1A 1AA')).toBe('SW1A');
    expect(marketplaceArea('Full street address')).toBe('');
  });

  it.each([
    '/dashboard',
    '/contractor/discover',
    '/landlord/reports',
    '/agency-work',
    '/tenant/properties/record',
    '/jobs/record',
  ])('preserves the %s workspace path', (path) => {
    expect(accountHelpHref(path)).toBe(
      '/account/help?from=' + encodeURIComponent(path)
    );
  });

  it.each([
    '//outside.test',
    '/\\outside.test',
    '/login',
    '/jobs?receipt=private',
    '/jobs/../login',
    '/account/help',
  ])('rejects an unsafe or unscoped return path %s', (path) => {
    expect(accountHelpReturnPath(path)).toBeNull();
  });
});
