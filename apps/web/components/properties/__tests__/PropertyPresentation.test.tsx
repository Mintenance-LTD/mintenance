import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { PropertyViewSwitcher } from '../PropertyViewSwitcher';
import RoomPhotoGallery from '@/app/properties/[id]/components/RoomPhotoGallery';
import { useNavSections } from '@/components/layouts/sidebar/sidebarNavConfig';
import { MintEditorialSidePanel } from '@/app/dashboard/components/mint-editorial/MintEditorialSidePanel';
const state = vi.hoisted(() => ({
  view: 'home',
  accountId: 'test-owner',
  enabled: true,
  ready: true,
  saved: true,
  setView: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/dashboard',
}));
vi.mock('@/hooks/usePropertyView', () => ({ usePropertyView: () => state }));
vi.mock('next/image', () => ({
  default: ({
    fill: _fill,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean }) => (
    <img {...props} />
  ),
}));
vi.mock('@/lib/csrf-client', () => ({ getCsrfHeaders: async () => ({}) }));
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  state.view = 'home';
  state.enabled = true;
  state.ready = true;
  state.saved = true;
  state.setView.mockClear();
});
function Navigation({
  role = 'homeowner',
}: {
  role?: 'homeowner' | 'contractor' | 'admin';
}) {
  return (
    <>
      {useNavSections(role).flatMap((section) =>
        section.items.map((item) => (
          <a key={item.href} href={item.href}>
            {item.label}
          </a>
        ))
      )}
    </>
  );
}
describe('property view controls', () => {
  it('shows the Agency shortcuts below Payment protected and hides them in Home and Rentals views', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            workspaces: [{ id: 'agency-one', role: 'owner' }],
          })
        )
      )
    );
    const sidePanel = (
      <MintEditorialSidePanel appointments={[]} escrowHeld={3.72} />
    );
    const view = render(sidePanel);
    expect(
      screen.queryByRole('region', { name: 'Agency workspace' })
    ).toBeNull();
    state.view = 'rentals';
    view.rerender(sidePanel);
    expect(
      screen.queryByRole('region', { name: 'Agency workspace' })
    ).toBeNull();
    state.view = 'agency';
    view.rerender(
      <MintEditorialSidePanel appointments={[]} escrowHeld={3.72} />
    );
    const queue = screen.getByRole('region', {
      name: 'Agency workspace',
    });
    const payment = screen.getByRole('heading', { name: 'Payment protected' });
    expect(
      payment.compareDocumentPosition(queue) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Action queue' })).toHaveAttribute(
      'href',
      '/properties/work-queue'
    );
    expect(
      screen.getByRole('link', { name: 'Tenant reports' })
    ).toHaveAttribute('href', '/landlord/reports');
    expect(
      await screen.findByRole('link', { name: 'Open Agency workspace' })
    ).toHaveAttribute('href', '/portfolio');
    expect(screen.getByRole('link', { name: 'CRM' })).toHaveAttribute(
      'href',
      '/portfolio?orgId=agency-one&view=crm'
    );
    const properties = screen.getByRole('link', { name: 'Properties' });
    expect(properties).toHaveAttribute('href', '/properties');
    expect(
      screen.getByText(
        /Workspace teammates and landlord records are managed separately/
      )
    ).toBeVisible();
    view.rerender(<MintEditorialSidePanel appointments={[]} escrowHeld={0} />);
    expect(
      screen.getByRole('region', { name: 'Agency workspace' })
    ).toBeVisible();
  });
  it('selects a presentation preference without checkout or permission writes', () => {
    render(<PropertyViewSwitcher />);
    fireEvent.click(
      screen.getByRole('button', { name: /Change property view/ })
    );
    expect(
      screen.getByText(/Your plan and property permissions still apply/)
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Agency' }));
    expect(state.setView).toHaveBeenCalledWith('agency');
    expect(screen.queryByRole('button', { name: 'Agency' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: /Change property view/ })
    );
    expect(
      screen.getByRole('link', { name: 'Plan & features' }).getAttribute('href')
    ).toBe('/homeowner/subscription');
    expect(
      screen.getByText(/Your plan and property permissions still apply/)
    ).toBeTruthy();
  });
  it('closes with Escape and outside presses, returning keyboard focus', () => {
    render(<PropertyViewSwitcher />);
    const trigger = screen.getByRole('button', {
      name: /Change property view/,
    });
    fireEvent.click(trigger);
    screen.getByRole('button', { name: 'Rentals' }).focus();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Rentals' }), {
      key: 'Escape',
    });
    expect(
      screen.queryByRole('region', { name: 'Choose your view' })
    ).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(
      screen.queryByRole('region', { name: 'Choose your view' })
    ).toBeNull();
  });
  it('does not expose the preference before identity loads', () => {
    state.enabled = false;
    const { container } = render(<PropertyViewSwitcher />);
    expect(container.textContent).toBe('');
  });
  it('hides rental tools in My home and team analytics until Agency, preserving core tasks', () => {
    const view = render(<Navigation />);
    for (const item of [
      'Tenant Reports',
      'Agency quote approvals',
      'Portfolio Inbox',
    ]) {
      expect(screen.queryByText(item)).toBeNull();
    }
    expect(screen.getByText('Properties')).toBeTruthy();
    expect(screen.getByText('Payments')).toBeTruthy();
    state.view = 'rentals';
    view.rerender(<Navigation />);
    for (const item of [
      'Tenant Reports',
      'Agency quote approvals',
      'Portfolio Inbox',
    ]) {
      expect(screen.getByText(item)).toBeTruthy();
    }
    expect(screen.queryByText('Year-over-Year')).toBeNull();
    state.view = 'agency';
    view.rerender(<Navigation />);
    expect(screen.getByText('Year-over-Year')).toBeTruthy();
    view.rerender(<Navigation role='contractor' />);
    expect(screen.getByText('Discover')).toBeTruthy();
    view.rerender(<Navigation role='admin' />);
    expect(screen.getByText('Audit Logs')).toBeTruthy();
  });
});
const rows = [
  {
    id: 'one',
    room_type: 'kitchen',
    file_name: 'first.png',
    photo_url: '/first.png',
    created_at: '2026-10-30T10:00:00Z',
  },
  {
    id: 'two',
    room_type: 'kitchen',
    file_name: 'second.png',
    photo_url: '/second.png',
    created_at: '2026-09-01T10:00:00Z',
  },
  {
    id: 'three',
    room_type: 'bathroom',
    file_name: 'bath.png',
    photo_url: '/bath.png',
    created_at: '2026-10-30T10:00:00Z',
  },
];
describe('web dated room albums', () => {
  it('filters dates within a room and resets the date when changing rooms', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue({ ok: true, json: async () => ({ photos: rows }) })
    );
    render(<RoomPhotoGallery propertyId='property-one' />);
    await screen.findByText('3 photos');
    fireEvent.change(screen.getByLabelText('Room'), {
      target: { value: 'kitchen' },
    });
    expect(screen.getAllByRole('img')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Upload date (UTC)'), {
      target: { value: '2026-09-01' },
    });
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByAltText('second.png')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Room'), {
      target: { value: 'bathroom' },
    });
    expect(screen.getByAltText('bath.png')).toBeTruthy();
    expect(screen.queryByLabelText('Upload date (UTC)')).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'View bath.png full size' })
        .getAttribute('href')
    ).toBe('/bath.png');
    expect(
      screen.getByText(/When a photo was taken is not recorded/)
    ).toBeTruthy();
  });
  it('shows a retry error rather than a successful empty album', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ photos: rows }),
      });
    vi.stubGlobal('fetch', fetcher);
    render(<RoomPhotoGallery propertyId='property-one' />);
    await screen.findByRole('alert');
    expect(screen.queryByText(/No photos in/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry photos' }));
    await screen.findByText('3 photos');
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('ignores a late response for the previous property', async () => {
    let resolve!: (value: unknown) => void;
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((done) => {
              resolve = done;
            })
        )
        .mockResolvedValue({ ok: true, json: async () => ({ photos: [] }) })
    );
    const result = render(<RoomPhotoGallery propertyId='property-one' />);
    result.rerender(<RoomPhotoGallery propertyId='property-two' />);
    await screen.findByText('0 photos');
    resolve({ ok: true, json: async () => ({ photos: rows }) });
    await waitFor(() => expect(screen.getByText('0 photos')).toBeTruthy());
    expect(screen.queryByText('3 photos')).toBeNull();
  });
});
