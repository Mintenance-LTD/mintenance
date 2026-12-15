import { expect, it, vi } from 'vitest';
import Reporting from '@/app/reporting/page';
import Paperwork from '@/app/documents/page';
import Nearby from '@/app/contractor/(dashboard)/jobs-near-you/page';

const state = vi.hoisted(() => ({ role: 'contractor' }));
vi.mock('@/lib/auth', () => ({ getCurrentUserFromCookies: async () => state }));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: state, loading: false }),
}));
vi.mock('next/navigation', () => ({
  redirect: (route: string) => {
    throw new Error(route);
  },
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: {} }));
vi.mock(
  '@/app/contractor/(dashboard)/jobs-near-you/components/JobsNearYouClient',
  () => ({ JobsNearYouClient: () => null })
);

it('sends contractors to their library before homeowner paperwork loads', () => {
  state.role = 'contractor';
  expect(() => Paperwork()).toThrow('/contractor/documents');
});
it.each([
  ['homeowner', '/analytics'],
  ['contractor', '/contractor/reporting'],
])('opens the working report for %s', async (role, url) => {
  state.role = role;
  await expect(Reporting()).rejects.toThrow(url);
});
it.each(['', 'configured'])(
  'uses the same nearby job search with either Maps configuration (%s)',
  async (key) => {
    state.role = 'contractor';
    vi.stubEnv('GOOGLE_MAPS_API_KEY', key);
    try {
      await expect(Nearby()).rejects.toThrow(
        '/contractor/discover?sort=distance'
      );
    } finally {
      vi.unstubAllEnvs();
    }
  }
);
