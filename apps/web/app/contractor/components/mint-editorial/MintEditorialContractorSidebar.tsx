'use client';

import {
  useContractorMenuPath,
  contractorMenuHref,
} from '../layout/useContractorMenuPath';
import Link from 'next/link';
import Image from 'next/image';
import { useNavSections } from '@/components/layouts/sidebar/sidebarNavConfig';
import type {
  NavItem,
  NavSection,
} from '@/components/layouts/sidebar/SidebarNavItems';
import { useBadgeCounts } from '@/components/layouts/sidebar/SidebarNotifications';
import { MintEditorialSidebarUserMenu } from '@/app/dashboard/components/mint-editorial/MintEditorialSidebarUserMenu';

import { useSidebarPosition } from '@/components/layouts/sidebar/useSidebarPosition';

function NavLink({
  item,
  active,
  badgeCount,
}: {
  item: NavItem;
  active: boolean;
  badgeCount: number | null;
}) {
  const Icon = item.icon;
  return (
    <Link
      data-tutorial={item.href
        .split('?')[0]
        .split('/')
        .pop()
        ?.replace('dashboard-enhanced', 'dashboard')}
      href={contractorMenuHref(item.href)}
      className={'me-nav-item ' + (active ? 'active' : '')}
      aria-current={active ? 'page' : undefined}
    >
      <Icon className='ic' />
      <span>{item.label}</span>
      {badgeCount !== null && badgeCount > 0 ? (
        <span className='count' aria-label={`${badgeCount} unread`}>
          {badgeCount > 99 ? '99+' : badgeCount}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Mint Editorial sidebar for the contractor surface. Mirrors the
 * homeowner MintEditorialSidebar but pulls from the contractor
 * branch of useNavSections — same source the legacy
 * ProfessionalContractorLayout uses, so the two layouts stay in
 * sync. Reuses the shared MintEditorialSidebarUserMenu (avatar +
 * popover with Settings + Sign out) so contractors also get the
 * logout fix shipped earlier today.
 */
export function MintEditorialContractorSidebar({
  contractorName,
  email,
  city,
  profileImageUrl,
}: {
  contractorName: string;
  email?: string;
  /** Optional city appended to the subtitle ("Contractor · London"). */
  city?: string | null;
  profileImageUrl?: string | null;
}) {
  const pathname = useContractorMenuPath();
  const sections = useNavSections('contractor') as NavSection[];
  const { ref, current } = useSidebarPosition(sections, pathname, 'contractor');
  const { getBadgeCount } = useBadgeCounts();

  // Subtitle priority: "Contractor · {city}" → "Contractor" → email.
  const subtitle = city ? `Contractor · ${city}` : email ? email : 'Contractor';

  return (
    <aside className='me-sidebar'>
      <Link href='/contractor/dashboard-enhanced' className='me-sidebar-brand'>
        <Image
          src='/assets/icon.png'
          alt=''
          width={26}
          height={26}
          className='brand-mark'
          priority
        />
        Mintenance
      </Link>

      <nav ref={ref} aria-label='Main navigation' className='me-sidebar-scroll'>
        {sections.map((section: NavSection) => (
          <div key={section.name}>
            <div className='me-sidebar-section'>{section.name}</div>
            {section.items.map((item: NavItem) => (
              <NavLink
                key={item.label}
                item={item}
                active={item.href.split('?')[0] === current}
                badgeCount={getBadgeCount(item.badge)}
              />
            ))}
          </div>
        ))}
      </nav>

      <MintEditorialSidebarUserMenu
        homeownerName={contractorName}
        subtitle={subtitle}
        profileImageUrl={profileImageUrl}
      />
    </aside>
  );
}
