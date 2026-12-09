'use client';

import type { ComponentProps } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { accountHelpHref } from '@/lib/support/account-help';

export function AccountHelpLink(
  props: Omit<ComponentProps<typeof Link>, 'href'>
) {
  return <Link {...props} href={accountHelpHref(usePathname())} />;
}
