'use client';

import { useLayoutEffect, useRef } from 'react';
type NavSection = { name: string; items: { href: string }[] };

export function currentSidebarHref(
  sections: NavSection[],
  pathname: string | null
) {
  const path = pathname?.split('?')[0];
  let match = '';
  for (const { items } of sections) {
    for (const { href } of items) {
      const target = href.split('?')[0];
      if (
        target.length > match.length &&
        (path === target ||
          (target !== '/dashboard' && path?.startsWith(target + '/')))
      ) {
        match = target;
      }
    }
  }
  return match;
}

// Pages own their individual shells. Persist only the menu offset in this
// tab, separately for each menu so the smaller initial view cannot reset it.
export function useSidebarPosition(
  sections: NavSection[],
  pathname: string | null,
  role: string,
  mounted = true
) {
  const ref = useRef<HTMLElement>(null);
  const current = currentSidebarHref(
    sections,
    (role === 'contractor' || role === 'classic-contractor') &&
      pathname === '/settings/notifications'
      ? '/contractor/settings'
      : pathname
  );
  const key =
    'mintenance:sidebar:' + role + ':' + sections.map((s) => s.name).join('-');
  useLayoutEffect(() => {
    const nav = ref.current;
    if (!mounted || !nav) return;
    try {
      const saved = sessionStorage.getItem(key);
      if (saved !== null) nav.scrollTop = Number(saved) || 0;
    } catch {
      /* Storage is optional in private browsing. */
    }
    const item = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (item && nav.clientHeight) {
      const box = nav.getBoundingClientRect();
      const row = item.getBoundingClientRect();
      if (row.top < box.top) nav.scrollTop -= box.top - row.top + 8;
      else if (row.bottom > box.bottom)
        nav.scrollTop += row.bottom - box.bottom + 8;
    }
    const remember = () => {
      if (!nav.clientHeight) return;
      try {
        sessionStorage.setItem(key, String(nav.scrollTop));
      } catch {
        /* optional */
      }
    };
    // Capture the position even if navigation happens before the scroll event.
    nav.addEventListener('click', remember, true);
    nav.addEventListener('scroll', remember, { passive: true });
    return () => {
      nav.removeEventListener('click', remember, true);
      nav.removeEventListener('scroll', remember);
    };
  }, [key, pathname, current, mounted]);
  return { ref, current };
}
