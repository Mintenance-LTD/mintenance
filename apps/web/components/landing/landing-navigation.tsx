'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  ChevronDown,
  CircleHelp,
  HardHat,
  House,
  Menu,
  PlayCircle,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import s from './navigation.module.css';

const audience = [
  { href: '/for-homeowners', label: 'Homeowners', icon: House },
  { href: '/for-letting-agents', label: 'Letting agents', icon: Building2 },
  { href: '/for-contractors', label: 'Contractors', icon: HardHat },
];
const resources = [
  { href: '/how-it-works#watch-demo', label: 'Watch demos', icon: PlayCircle },
  { href: '/resources', label: 'Guides and resources', icon: BookOpen },
  { href: '/verification', label: 'Contractor checks', icon: ShieldCheck },
  { href: '/help', label: 'Help centre', icon: CircleHelp },
];
const links = [
  { label: 'Who it’s for', items: audience },
  { label: 'How it works', href: '/how-it-works' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Resources', items: resources },
  { label: 'Contact', href: '/contact' },
];

export function LandingNavigation() {
  const { user, loading } = useCurrentUser();
  const path = usePathname();
  const accountHref =
    user?.role === 'contractor'
      ? '/contractor/dashboard-enhanced'
      : user?.role === 'admin'
        ? '/admin'
        : user
          ? '/dashboard'
          : '/login';
  const [open, setOpen] = useState('');
  const [mobile, setMobile] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen('');
    setMobile(false);
  }
  useEffect(() => {
    close();
  }, [path]);
  useEffect(() => {
    if (!open && !mobile) return;
    function outside(event: Event) {
      if (!nav.current?.contains(event.target as Node)) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (open) {
        nav.current
          ?.querySelector<HTMLButtonElement>(
            'button[aria-expanded="true"][data-disclosure]'
          )
          ?.focus();
        setOpen('');
      } else {
        close();
        toggle.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, mobile]);
  return (
    <nav
      ref={nav}
      data-theme='mint-editorial'
      aria-label='Main navigation'
      className={s.nav}
    >
      <div className={s.bar}>
        <Link href='/' className={s.brand} onClick={close}>
          <Image
            alt=''
            src='/assets/logo-mark.png'
            width={36}
            height={36}
            unoptimized
          />
          Mintenance
        </Link>
        <button
          type='button'
          ref={toggle}
          aria-controls='public-pages'
          aria-expanded={mobile}
          aria-label={mobile ? 'Close menu' : 'Open menu'}
          className={s.toggle}
          onClick={() => {
            setMobile(!mobile);
            setOpen('');
          }}
        >
          {mobile ? <X /> : <Menu />}
        </button>
        <div id='public-pages' className={s.links} data-expanded={mobile}>
          {links.map(({ label, items, href }, index) =>
            items ? (
              <div key={label} className={s.group}>
                <button
                  type='button'
                  data-disclosure
                  aria-controls={'links-' + index}
                  aria-expanded={open === label}
                  onClick={() => setOpen(open === label ? '' : label)}
                >
                  {label}
                  <ChevronDown size={15} aria-hidden />
                </button>
                <div
                  id={'links-' + index}
                  className={s.panel}
                  hidden={open !== label}
                >
                  {items.map(({ href, label, icon: Icon }) => (
                    <Link
                      key={href}
                      href={href}
                      onClick={close}
                      aria-current={path === href ? 'page' : undefined}
                    >
                      <Icon size={20} aria-hidden />
                      {label}
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <Link
                key={label}
                href={href}
                onClick={close}
                aria-current={path === href ? 'page' : undefined}
              >
                {label}
              </Link>
            )
          )}
          {!user && (
            <Link href='/register' onClick={close} className={s.mobileStart}>
              Get started <ArrowUpRight size={17} aria-hidden />
            </Link>
          )}
        </div>
        <div className={s.actions}>
          {!loading && (
            <Link href={accountHref} onClick={close}>
              {user ? 'Dashboard' : 'Sign in'}
            </Link>
          )}
          {!user && (
            <Link href='/register' onClick={close} className={s.start}>
              Get started <ArrowUpRight size={17} aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
}
