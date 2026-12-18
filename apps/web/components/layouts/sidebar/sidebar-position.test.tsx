import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { currentSidebarHref, useSidebarPosition } from './useSidebarPosition';
const sections = [
  {
    name: 'AGENCY',
    items: ['/properties', '/properties/work-queue', '/landlord/reports'].map(
      (href) => ({ href, label: href, icon: () => null })
    ),
  },
];
function Menu({ role = 'homeowner', path = '/properties/work-queue' }) {
  const { ref, current } = useSidebarPosition(sections, path, role);
  return (
    <nav ref={ref}>
      {sections[0].items.map(({ href }) => (
        <a
          href={href}
          key={href}
          aria-current={href === current ? 'page' : undefined}
        >
          {href}
        </a>
      ))}
    </nav>
  );
}
afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});
it('selects only the closest matching page, including a nested queue', () => {
  render(<Menu />);
  expect(screen.getAllByRole('link', { current: 'page' })).toHaveLength(1);
  expect(currentSidebarHref(sections, '/properties/work-queue/123')).toBe(
    '/properties/work-queue'
  );
  expect(currentSidebarHref(sections, '/properties/work-queue-old')).toBe(
    '/properties'
  );
});
it('keeps the same scroll offset when the shell remounts and separates roles', () => {
  const start = render(<Menu />);
  const nav = screen.getByRole('navigation');
  Object.defineProperty(nav, 'clientHeight', { value: 400 });
  nav.scrollTop = 236;
  fireEvent.scroll(nav);
  start.unmount();
  const contractor = render(<Menu role='contractor' />);
  expect(screen.getByRole('navigation').scrollTop).toBe(0);
  contractor.unmount();
  render(<Menu path='/landlord/reports' />);
  expect(screen.getByRole('navigation').scrollTop).toBe(236);
});
it('tolerates unavailable storage', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error();
  });
  render(<Menu />);
  expect(screen.getByRole('navigation')).toBeInTheDocument();
});

it('restores a contractor menu rendered after hydration and highlights shared settings', () => {
  function Classic({ mounted }: { mounted: boolean }) {
    const { ref, current } = useSidebarPosition(
      [
        {
          name: 'Account',
          items: [{ href: '/contractor/settings' }, { href: '/notifications' }],
        },
      ],
      '/settings/notifications',
      'classic-contractor',
      mounted
    );
    return mounted ? <nav ref={ref}>{current}</nav> : null;
  }
  sessionStorage.setItem(
    'mintenance:sidebar:classic-contractor:Account',
    '230'
  );
  const { rerender } = render(<Classic mounted={false} />);
  rerender(<Classic mounted />);
  const nav = screen.getByRole('navigation');
  expect(nav).toHaveTextContent('/contractor/settings');
  expect(nav.scrollTop).toBe(230);
});
