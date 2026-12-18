import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FeatureExplorer } from './FeatureExplorer';

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    // Strip Next's layout props when rendering the image in jsdom.
    <img src={src} alt={alt} />
  ),
}));

afterEach(cleanup);

it('keeps the mobile preference through features with only a web preview', () => {
  const features = ['Post', 'Guidance', 'Review'].map((title, i) => ({
    icon: null,
    title,
    description: title,
    screenshot: '/' + title + '.webp',
    screenshotAlt: title + ' on web',
    ...(i === 1
      ? {}
      : {
          mobileScreenshot: '/mobile-' + title + '.webp',
          mobileAlt: title + ' on mobile',
        }),
  }));
  render(<FeatureExplorer title='Explore' features={features} />);
  const click = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));
  const preview = () =>
    screen.getByRole('button', { name: /^Enlarge/ }).querySelector('img');
  click('View mobile');
  expect(preview()?.getAttribute('alt')).toBe('Post on mobile');
  click('Guidance');
  expect(preview()?.getAttribute('alt')).toBe('Guidance on web');
  click('Review');
  expect(preview()?.getAttribute('alt')).toBe('Review on mobile');
  click('View web');
  expect(preview()?.getAttribute('alt')).toBe('Review on web');
});
