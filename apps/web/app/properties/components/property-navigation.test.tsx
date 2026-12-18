import { render, screen, fireEvent } from '@testing-library/react';
import { vi, expect, it, afterEach } from 'vitest';
import { MintEditorialProperties } from './MintEditorialProperties';
import { PropertyPhotoPicker } from './PropertyPhotoPicker';
import { uploadPropertyPhotos } from './uploadPropertyPhotos';
import { createPropertySchema } from '@/lib/validation/schemas-user';
vi.mock('@/app/dashboard/components/HomeownerPageWrapper', () => ({
  HomeownerPageWrapper: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('./PendingPropertyInvites', () => ({
  PendingPropertyInvites: () => null,
}));
afterEach(() => vi.unstubAllGlobals());
it('filters owned homes and opens the correct records without removing shared homes', () => {
  const home = {
    id: '1',
    property_name: 'Hill Cottage',
    address: '21 West Street, LS1 3BA',
    activeJobs: 1,
    completedJobs: 0,
    totalSpent: 0,
    lastServiceDate: null,
  };
  render(
    <MintEditorialProperties
      properties={[
        home,
        {
          ...home,
          id: '2',
          property_name: 'Mill',
          address: 'Church Lane',
          activeJobs: 0,
        },
      ]}
      propertyLimit={2}
      sharedProperties={<span>Shared house</span>}
    />
  );
  expect(screen.queryByRole('link', { name: 'Add property' })).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'LS13ba' },
  });
  expect(
    screen.getByRole('link', { name: 'Records for Hill Cottage' })
  ).toHaveAttribute('href', '/properties/1?tab=manage&manage=records');
  expect(screen.queryByText('Mill')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'mill' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Active jobs' }));
  expect(screen.getByText('Shared house')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByText('Mill')).toBeVisible();
});
it('accepts positive whole square feet and preserves a studio with zero bedrooms', () => {
  const data = {
    property_name: 'Home',
    property_type: 'house',
    address: '1 High Street',
    bedrooms: 0,
    square_footage: 728,
  };
  expect(createPropertySchema.parse(data)).toMatchObject(data);
  expect(
    createPropertySchema.safeParse({ ...data, square_footage: 0 }).success
  ).toBe(false);
  expect(
    createPropertySchema.safeParse({ ...data, square_footage: 1.5 }).success
  ).toBe(false);
});
it('handles a photo drop, rejects non-images and detects missing uploads', async () => {
  const select = vi.fn();
  render(<PropertyPhotoPicker count={0} onFiles={select} disabled={false} />);
  const target = screen.getByLabelText('Choose property photos');
  const photo = new File(['test'], 'home.jpg', { type: 'image/jpeg' });
  fireEvent.drop(target, {
    dataTransfer: {
      files: [new File(['x'], 'text.txt', { type: 'text/plain' })],
    },
  });
  expect(screen.getByRole('alert')).toBeVisible();
  expect(select).not.toHaveBeenCalled();
  fireEvent.drop(target, { dataTransfer: { files: [photo] } });
  expect(select).toHaveBeenCalledWith([photo]);
  expect(screen.queryByRole('alert')).toBeNull();
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ urls: ['https://example.org/first.jpg'] })
    )
    .mockResolvedValueOnce(Response.json({ urls: [] }));
  vi.stubGlobal('fetch', request);
  await expect(uploadPropertyPhotos([photo, photo], {})).rejects.toThrow(
    'Photo 2'
  );
  expect(request).toHaveBeenCalledTimes(2);
});
