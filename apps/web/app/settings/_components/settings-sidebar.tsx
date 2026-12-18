import Link from 'next/link';
import {
  Bell,
  CreditCard,
  Palette,
  ShieldCheck,
  Sparkles,
  UserRound,
  LockKeyhole,
} from 'lucide-react';
import { SIDEBAR_SECTIONS, type SectionKey } from './types';
const icons = {
  profile: UserRound,
  account: ShieldCheck,
  notifications: Bell,
  payments: CreditCard,
  automation: Sparkles,
  appearance: Palette,
  privacy: LockKeyhole,
};
export function SettingsSidebar({
  activeSection,
  onSectionChange,
}: {
  activeSection: SectionKey;
  onSectionChange: (section: SectionKey) => void;
}) {
  return (
    <aside className='settings-nav min-w-0'>
      <nav
        aria-label='Settings sections'
        className='rounded-2xl border border-[var(--me-line)] bg-white p-2 lg:sticky lg:top-6'
      >
        <p className='px-3 pb-2 pt-3 text-xs font-semibold uppercase tracking-widest text-[var(--me-ink-3)]'>
          Settings
        </p>
        <div className='grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1'>
          {SIDEBAR_SECTIONS.map(({ key, label, href }) => {
            const Icon = icons[key];
            const active = key === activeSection;
            const props = {
              className:
                'flex min-h-11 items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-sm ' +
                (active
                  ? 'bg-[var(--me-brand-soft)] text-[var(--me-brand)] font-semibold'
                  : 'text-[var(--me-ink-2)] hover:bg-[var(--me-bg)]'),
              'aria-current': active ? ('page' as const) : undefined,
            };
            const content = (
              <>
                <Icon size={17} aria-hidden className='shrink-0' />
                {label}
              </>
            );
            return href ? (
              <Link key={key} href={href} {...props}>
                {content}
              </Link>
            ) : (
              <button
                key={key}
                type='button'
                {...props}
                onClick={() => onSectionChange(key)}
              >
                {content}
              </button>
            );
          })}
        </div>
      </nav>
    </aside>
  );
}
