'use client';
import { usePathname, useSearchParams } from 'next/navigation';
// The portfolio is a profile tab. Keep its own sidebar selection even after the legacy URL redirects.
export function useContractorMenuPath() {
  const pathname = usePathname();
  const query = useSearchParams();
  return pathname === '/contractor/profile' && query.get('tab') === 'portfolio'
    ? '/contractor/portfolio'
    : pathname;
}
export function contractorMenuHref(href: string) {
  return href === '/contractor/portfolio'
    ? '/contractor/profile?tab=portfolio'
    : href;
}
