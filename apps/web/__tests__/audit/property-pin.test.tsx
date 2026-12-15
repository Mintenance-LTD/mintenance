import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PropertyLocationPin } from '@/app/properties/components/PropertyLocationPin';

const centre = vi.hoisted(() => vi.fn());
vi.mock('@/components/maps/DynamicGoogleMap', () => ({
  DynamicGoogleMap: ({ onMapLoad }: { onMapLoad: (m: unknown) => void }) => (
    <button
      type='button'
      onClick={() => onMapLoad({ setOptions: vi.fn(), getCenter: centre })}
    >
      Load map
    </button>
  ),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  centre.mockReset();
});

it('looks up only the postcode and saves only the confirmed building pin', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(Response.json({ latitude: 51.45, longitude: -2.6 }));
  vi.stubGlobal('fetch', fetcher);
  const change = vi.fn();
  render(
    <PropertyLocationPin postcode='BS1 5AH' value={null} onChange={change} />
  );
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Add map pin'));
  fireEvent.click(await screen.findByText('Load map'));
  expect(fetcher).toHaveBeenCalledWith(
    '/api/geocode?address=BS1%205AH',
    expect.objectContaining({ cache: 'no-store' })
  );
  centre.mockReturnValueOnce({ lat: () => 23, lng: () => 1 });
  fireEvent.click(screen.getByText('Use this pin'));
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
  centre.mockReturnValue({ lat: () => 51.45123, lng: () => -2.61234 });
  fireEvent.click(screen.getByText('Use this pin'));
  expect(change).toHaveBeenCalledWith({
    latitude: 51.45123,
    longitude: -2.61234,
  });
});
it('keeps the stored location on cancel without another postcode request', () => {
  const change = vi.fn(),
    fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(
    <PropertyLocationPin
      postcode=''
      saved={{ latitude: 51.4, longitude: -2 }}
      value={null}
      onChange={change}
    />
  );
  fireEvent.click(screen.getByText('Adjust pin'));
  fireEvent.click(screen.getByText('Cancel'));
  expect(fetcher).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});
it('supports retry after an unavailable postcode', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('', { status: 422 }))
  );
  render(
    <PropertyLocationPin postcode='invalid' value={null} onChange={vi.fn()} />
  );
  fireEvent.click(screen.getByText('Add map pin'));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByText('Add map pin')).not.toBeDisabled();
});
