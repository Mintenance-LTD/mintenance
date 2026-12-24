import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Icon } from '../Icon';

it('preserves legacy icon names, labels and fallbacks with named imports', () => {
  const { rerender } = render(<Icon name='starFilled' title='Favourite' />);
  expect(screen.getByRole('img', { name: 'Favourite' })).toHaveAttribute(
    'fill',
    'currentColor'
  );
  rerender(<Icon name='HOME' title='Home' />);
  expect(screen.getByRole('img', { name: 'Home' })).toHaveClass('lucide-house');
  rerender(<Icon name='mintLeaf' title='Logo' />);
  expect(
    screen.getByRole('img', { name: 'Logo' }).querySelector('path')
  ).toBeTruthy();
  rerender(<Icon name='constructor' title='Unknown' />);
  expect(screen.getByRole('img', { name: 'Unknown' })).toHaveClass(
    'lucide-info'
  );
});
