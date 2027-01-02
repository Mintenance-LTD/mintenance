import { useSyncExternalStore } from 'react';
const navigation = vi.hoisted(() => ({
  query: 'tab=manage',
  view: 'rentals',
  listeners: new Set<() => void>(),
  replace: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/properties/property',
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (listener) => {
          navigation.listeners.add(listener);
          return () => navigation.listeners.delete(listener);
        },
        () => navigation.query
      )
    ),
  useRouter: () => ({
    replace: (url: string) => {
      navigation.replace(url);
      navigation.query = url.split('?')[1] ?? '';
      navigation.listeners.forEach((fn) => fn());
    },
  }),
}));
vi.mock('@/app/properties/[id]/components/TenancyInspections', () => ({
  default: () => null,
}));
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MintEditorialPropertyManage } from '@/app/properties/[id]/components/MintEditorialPropertyManage';
vi.mock('@/hooks/usePropertyView', () => ({
  usePropertyView: () => ({ view: navigation.view }),
}));
const mocks = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: mocks }));
vi.mock('@/lib/csrf-client', () => ({ getCsrfToken: async () => 'test' }));
vi.mock('@/components/FeatureGateCard', () => ({
  FeatureGateCard: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/app/properties/[id]/components/RecurringMaintenance', () => ({
  default: () => null,
}));
vi.mock('@/app/properties/[id]/components/TeamAccess', () => ({
  default: () => <p>Manage team access</p>,
}));
vi.mock('@/app/properties/[id]/components/TenantContacts', () => ({
  default: () => null,
}));
vi.mock('@/app/properties/[id]/components/RoomPhotoGallery', () => ({
  default: () => null,
}));
const fetchMock = vi.fn();
const token = {
  id: 'token',
  property_id: 'property',
  label: 'Ground floor',
  is_active: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  navigation.query = 'tab=manage';
  navigation.view = 'rentals';
  vi.stubGlobal('fetch', fetchMock);
});
const show = () =>
  render(
    <MintEditorialPropertyManage
      propertyId='property'
      propertyName='Synthetic home'
      jobs={[]}
    />
  );
it('directs Agency buyers to a separate job with photos for the current property', async () => {
  navigation.view = 'agency';
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ tokens: [] }),
  });
  show();
  expect(
    await screen.findByRole('link', { name: 'Post a job for this property' })
  ).toHaveAttribute('href', '/jobs/create?property_id=property');
  expect(
    screen.getByText(/separate job for each property.*at least one photo/i)
  ).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /post across multiple properties/i })
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Export job history' }));
  expect(mocks.error).toHaveBeenCalledWith('No completed jobs to export');
  expect(mocks.success).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(
    '/api/jobs/bulk'
  );
});
it('honours a People and access link from Home mode', () => {
  navigation.view = 'home';
  navigation.query = 'tab=manage&manage=people';
  show();
  expect(
    screen.getByRole('heading', { name: 'People and access' })
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: /People and access/ })
  ).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Manage team access')).toBeVisible();
});
it('offers task-based management sections and retries a failed reporting-link load', async () => {
  fetchMock
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ tokens: [] }) });
  show();
  fireEvent.click(screen.getByRole('button', { name: /People and access/ }));
  expect(
    screen.getByRole('navigation', { name: 'Property management sections' })
  ).toBeDefined();
  await screen.findByRole('button', { name: 'Retry reporting links' });
  expect(screen.queryByText('No reporting links yet.')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry reporting links' })
  );
  await screen.findByText('No reporting links yet.');
  expect(screen.queryByText('Portfolio analytics')).toBeNull();
});
it('shows all links and keeps the current state when disabling fails', async () => {
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      tokens: [
        token,
        ...[2, 3, 4].map((id) => ({
          ...token,
          id: String(id),
          label: `Link ${id}`,
        })),
      ],
    }),
  });
  show();
  fireEvent.click(screen.getByRole('button', { name: /People and access/ }));
  await screen.findByText('Link 4 · Active');
  fetchMock.mockResolvedValueOnce({ ok: false });
  fireEvent.click(screen.getAllByRole('button', { name: 'Disable' })[0]);
  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith('Failed to update link')
  );
  expect(screen.getByText('Ground floor · Active')).toBeDefined();
  expect(mocks.success).not.toHaveBeenCalled();
});
