'use client';

import { Menu, X } from 'lucide-react';
import { AdminVerificationProvider } from '@/components/admin/AdminVerificationProvider';
import React, { useState, useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { Icon } from '@/components/ui/Icon';
import { SessionManager } from '@/lib/session-manager';
import { logger } from '@/lib/logger';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { AdminNotificationBell } from '@/components/admin/AdminNotificationBell';
import { adminNavSections } from './adminNavConfig';
import type { NavItem, NavSection } from './adminNavConfig';

interface AdminLayoutShellProps {
  children: React.ReactNode;
  user: {
    id: string;
    email: string;
    role: 'admin';
    first_name?: string;
    last_name?: string;
  };
}

const AUTH_ROUTES = [
  '/admin/login',
  '/admin/register',
  '/admin/forgot-password',
];

export function AdminLayoutShell(props: AdminLayoutShellProps) {
  const { children, user = { id: '', email: '', role: 'admin' as const } } =
    props || {};
  const pathname = usePathname();
  const router = useRouter();
  const [desktopCollapsed, setIsCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileMenu = useRef<HTMLButtonElement>(null);
  const closeMenu = useRef<HTMLButtonElement>(null);
  const isCollapsed = desktopCollapsed && !mobileOpen;
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!mobileOpen) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const close = () => setMobileOpen(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeMenu.current?.focus();
    document.addEventListener('keydown', escape);
    desktop.addEventListener('change', close);
    const trigger = mobileMenu.current;
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', escape);
      desktop.removeEventListener('change', close);
      trigger?.focus({ preventScroll: true });
    };
  }, [mobileOpen]);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // SECURITY: Never render sidebar on auth routes — prevents leaking admin nav to unauthenticated users
  if (
    pathname &&
    AUTH_ROUTES.some(
      (route) => pathname === route || pathname.startsWith(route + '?')
    )
  ) {
    return <>{children}</>;
  }

  const handleLogout = async (): Promise<void> => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      const sessionManager = SessionManager.getInstance();
      sessionManager.clearSession();
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { ...(await getCsrfHeaders()) },
      });
      router.push('/admin/login');
      router.refresh();
    } catch (error) {
      logger.error('Logout failed', error);
      router.push('/admin/login');
    } finally {
      setIsLoggingOut(false);
    }
  };

  const activeHref = adminNavSections
    .flatMap((section) => section.items)
    .map((item) => item.href)
    .filter(
      (href) =>
        href === pathname ||
        (href !== '/admin' && pathname?.startsWith(href + '/'))
    )
    .sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => activeHref === href;

  const userInitials =
    user.first_name && user.last_name
      ? `${user.first_name.charAt(0)}${user.last_name.charAt(0)}`.toUpperCase()
      : user.email.charAt(0).toUpperCase();

  return (
    <div className='flex min-h-screen bg-[#f3f7f4]'>
      {/* Skip to content */}
      <a
        href='#main-content'
        className='sr-only focus:not-sr-only focus:absolute focus:z-[9999] focus:top-4 focus:left-4 focus:px-4 focus:py-2 focus:bg-white focus:text-[#565e74] focus:rounded-lg focus:shadow-lg focus:font-semibold'
      >
        Skip to content
      </a>

      {mobileOpen && (
        <div
          aria-hidden='true'
          className='fixed inset-0 z-40 bg-black/40 lg:hidden'
          onClick={() => setMobileOpen(false)}
        />
      )}
      {/* Sidebar */}
      <aside
        id='admin-navigation'
        aria-label='Admin navigation sidebar'
        onClick={(event) => {
          if ((event.target as Element).closest('a')) setMobileOpen(false);
        }}
        className={`fixed left-0 top-0 h-dvh z-50 ${mobileOpen ? 'flex' : 'hidden lg:flex'} flex-col bg-[#e9f1eb] border-r border-[#d8e2da] transition-all duration-300 ${
          isCollapsed ? 'w-20' : 'w-72 max-w-full'
        }`}
      >
        {/* Logo */}
        <div className='px-3 py-4 flex items-center justify-between'>
          <div className='flex items-center gap-3'>
            <div className='w-8 h-8 rounded-lg bg-white border border-[#d8e2da] flex items-center justify-center flex-shrink-0'>
              <Image
                src='/assets/logo-mark.png'
                alt='Mintenance'
                width={24}
                height={24}
              />
            </div>
            {!isCollapsed && (
              <div>
                <h1 className='text-xl font-bold tracking-tighter text-[#1a2520] leading-none'>
                  Mintenance
                </h1>
                <p className='text-[10px] text-slate-500 uppercase tracking-widest mt-0.5'>
                  Admin Console
                </p>
              </div>
            )}
          </div>
          <div className='flex items-center gap-2'>
            {!isCollapsed && <AdminNotificationBell userId={user.id} />}
            <button
              ref={closeMenu}
              type='button'
              className='lg:hidden grid size-11 place-items-center'
              aria-label='Close admin menu'
              onClick={() => setMobileOpen(false)}
            >
              <X size={20} />
            </button>
            <button
              onClick={() => setIsCollapsed(!isCollapsed)}
              aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className='w-7 h-7 rounded-full bg-[#dceae5] text-[#4a5751] hidden lg:flex items-center justify-center hover:bg-[#dee9e0] hover:text-[#245748] transition-all flex-shrink-0'
            >
              <Icon
                name={isCollapsed ? 'chevronRight' : 'chevronLeft'}
                size={14}
                color='currentColor'
              />
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav
          aria-label='Admin main navigation'
          className='flex-1 px-3 py-2 overflow-y-auto'
        >
          {adminNavSections.map((section) => (
            <SidebarSection
              key={section.title || 'top'}
              section={section}
              isCollapsed={isCollapsed}
              isActive={isActive}
            />
          ))}
        </nav>

        {/* User + Logout */}
        <div className='px-4 py-4 border-t border-[#d8e2da] mt-auto'>
          <div className='flex items-center gap-3 mb-4'>
            <div className='w-10 h-10 rounded-full bg-[#2f6f5f] flex items-center justify-center text-white font-bold text-sm flex-shrink-0'>
              {userInitials}
            </div>
            {!isCollapsed && (
              <div className='flex-1 min-w-0'>
                <p className='text-sm font-semibold text-[#1a2520] truncate'>
                  {user.first_name && user.last_name
                    ? `${user.first_name} ${user.last_name}`
                    : user.email}
                </p>
                <p className='text-[10px] text-slate-500 truncate'>Admin</p>
              </div>
            )}
          </div>
          <button
            onClick={handleLogout}
            disabled={isLoggingOut}
            aria-label='Log out of admin panel'
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-[#4a5751] hover:text-[#245748] hover:bg-[#dee9e0] transition-all text-sm ${
              isLoggingOut ? 'opacity-50 cursor-not-allowed' : ''
            }`}
          >
            <Icon name='logOut' size={18} color='currentColor' />
            {!isCollapsed && <span>Log Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main
        id='main-content'
        role='main'
        inert={mobileOpen}
        className={`flex-1 min-w-0 min-h-screen transition-all duration-300 ${
          isCollapsed ? 'lg:ml-20' : 'lg:ml-72'
        }`}
      >
        <div className='flex lg:hidden items-center justify-between border-b border-emerald-950/10 px-4 py-2'>
          <button
            type='button'
            ref={mobileMenu}
            onClick={() => setMobileOpen(true)}
            aria-expanded={mobileOpen}
            aria-controls='admin-navigation'
            className='inline-flex gap-2 items-center min-h-11 font-semibold text-emerald-900'
          >
            <Menu size={20} /> Admin menu
          </button>
          <Link href='/admin' className='font-semibold'>
            Mintenance
          </Link>
        </div>
        <AdminVerificationProvider>{children}</AdminVerificationProvider>
      </main>
    </div>
  );
}

/* ── Sidebar sub-components ──────────────────────────────────────────── */

function SidebarSection({
  section,
  isCollapsed,
  isActive,
}: {
  section: NavSection;
  isCollapsed: boolean;
  isActive: (href: string) => boolean;
}) {
  return (
    <div className='mb-1'>
      {section.title && !isCollapsed && (
        <>
          <div className='h-px bg-[#d8e2da] mx-2 my-2' />
          <p className='text-[10px] font-bold uppercase tracking-widest text-slate-500 px-4 py-1'>
            {section.title}
          </p>
        </>
      )}
      {section.title && isCollapsed && (
        <div className='h-px bg-[#d8e2da] mx-3 my-2' />
      )}
      {section.items.map((item) => (
        <SidebarLink
          key={item.href}
          item={item}
          isCollapsed={isCollapsed}
          active={isActive(item.href)}
        />
      ))}
    </div>
  );
}

function SidebarLink({
  item,
  isCollapsed,
  active,
}: {
  item: NavItem;
  isCollapsed: boolean;
  active: boolean;
}) {
  return (
    <Link
      href={item.href}
      prefetch={false}
      aria-label={isCollapsed ? item.label : undefined}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 px-4 py-2.5 my-0.5 rounded-lg text-sm transition-all ${
        active
          ? 'bg-[#dceae5] text-[#245748] font-semibold'
          : 'text-[#4a5751] hover:text-[#245748] hover:bg-[#dee9e0]'
      }`}
    >
      <div className='w-5 h-5 flex items-center justify-center flex-shrink-0'>
        <Icon
          name={item.icon}
          size={18}
          color={active ? '#245748' : 'currentColor'}
        />
      </div>
      {!isCollapsed && (
        <>
          <span className='flex-1'>{item.label}</span>
        </>
      )}
    </Link>
  );
}
