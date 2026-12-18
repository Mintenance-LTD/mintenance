import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import CorrectAssessmentPage from '@/app/building-assessments/[id]/correct/page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'example' }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/building-surveyor/YOLOCorrectionPanel', () => ({
  YOLOCorrectionPanel: ({ imageUrls }: { imageUrls: string[] }) => (
    <p>{imageUrls.join(',')}</p>
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([null, ''])(
  'prevents corrections when a missing image (%s) would shift the remaining indices',
  async (missing) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          images: [{ image_url: missing }, { image_url: 'second.jpg' }],
        })
      )
    );
    render(<CorrectAssessmentPage />);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'One or more photos'
    );
    expect(screen.queryByText('second.jpg')).toBeNull();
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/building-assessments/example'
    );
  }
);

it('keeps original image order when all photos are available', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        images: [{ image_url: 'first.jpg' }, { image_url: 'second.jpg' }],
      })
    )
  );
  render(<CorrectAssessmentPage />);
  expect(await screen.findByText('first.jpg,second.jpg')).toBeVisible();
});
