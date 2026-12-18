'use client';

import React, { useEffect, useState } from 'react';
import { Check, Monitor } from 'lucide-react';

/**
 * Appearance settings section — Direction A · Mint Editorial. Renders
 * on the `--me-*` tokens. The swatch arrays below intentionally carry
 * raw hex — they are literal colour previews of each theme palette.
 */

type Theme = 'default' | 'mint-editorial';

function readThemeCookie(): Theme {
  // Mint Editorial is the platform default — only an explicit `default`
  // cookie value opts a user out. A missing cookie therefore resolves to
  // Mint Editorial, matching what the middleware injects.
  if (typeof document === 'undefined') return 'mint-editorial';
  const match = document.cookie.match(/(?:^|;\s*)mintenance-theme=([^;]+)/);
  return match?.[1] === 'default' ? 'default' : 'mint-editorial';
}

const OPTIONS: Array<{
  value: Theme;
  title: string;
  description: string;
  swatches: string[];
}> = [
  {
    value: 'mint-editorial',
    title: 'Mint',
    description: 'A soft green sidebar and a light workspace.',
    swatches: ['#3F8C7A', '#1A2520', '#F3F7F4', '#C49A4D'],
  },
  {
    value: 'default',
    title: 'Classic',
    description: 'A white sidebar with navy text and emerald highlights.',
    swatches: ['#0F172A', '#10B981', '#F8FAFC', '#F59E0B'],
  },
];

interface AppearanceSectionProps {
  /** Where to redirect the user after the cookie is set. Defaults to
   *  the homeowner settings appearance section; contractors pass
   *  their own settings path so they don't land on the wrong page. */
  redirectPath?: string;
}

export function AppearanceSection({
  redirectPath = '/settings?section=appearance',
}: AppearanceSectionProps = {}) {
  const [active, setActive] = useState<Theme>('mint-editorial');

  // Read the cookie on the client only — the page is rendered as a
  // client component so we don't have access to `next/headers`.
  useEffect(() => {
    setActive(readThemeCookie());
  }, []);

  // Encode the redirect path so query strings inside it survive
  // being nested in our own ?redirect= query string.
  const encodedRedirect = encodeURIComponent(redirectPath);

  return (
    <div>
      <h1 className='t-h1'>Appearance</h1>
      <p className='t-body mt-1'>Choose a theme for this browser.</p>
      <div className='mt-6 grid gap-4 sm:grid-cols-2'>
        {OPTIONS.map(({ value, title, description, swatches }) => {
          const selected = active === value;
          const mint = value === 'mint-editorial';
          const [accent, ink, bg] = swatches;
          const content = (
            <>
              <div
                aria-hidden
                className='flex h-40 gap-3 overflow-hidden rounded-xl border border-black/5 p-3'
                style={{ background: bg }}
              >
                <div
                  className='w-1/4 rounded-lg p-2'
                  style={{ background: mint ? '#daeae2' : '#ffffff' }}
                >
                  <div
                    className='mb-4 size-4 rounded-md'
                    style={{ background: mint ? accent : ink }}
                  />
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className='mb-2 h-1.5 rounded'
                      style={{
                        background: mint ? accent : ink,
                        opacity: n === 2 ? 1 : 0.32,
                      }}
                    />
                  ))}
                </div>
                <div className='flex flex-1 flex-col gap-2 pt-2'>
                  <div
                    className='h-2 w-1/2 rounded'
                    style={{ background: mint ? ink : accent }}
                  />
                  <div className='flex gap-2'>
                    {[0, 1].map((n) => (
                      <div
                        key={n}
                        className='h-10 flex-1 rounded-md bg-white p-2 shadow-sm'
                      >
                        <div
                          className='size-3 rounded-full'
                          style={{
                            background: n ? swatches[3] : mint ? accent : ink,
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className='flex flex-1 items-end gap-1 rounded-md bg-white p-2'>
                    {[45, 83, 40, 68, 55, 95, 77, 100].map((h) => (
                      <div
                        key={h}
                        className='flex-1 rounded-t-sm'
                        style={{
                          height: h + '%',
                          background: mint ? accent : ink,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div className='mt-4 flex items-center justify-between gap-2 font-semibold'>
                {title}
                {selected && (
                  <span className='inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-900'>
                    <Check size={14} />
                    Active
                  </span>
                )}
              </div>
              <p className='mt-2 text-sm text-[var(--me-ink-2)]'>
                {description}
              </p>
              {!selected && (
                <span className='mt-3 block text-sm font-semibold text-[var(--me-brand)]'>
                  Use {title}
                </span>
              )}
            </>
          );
          const base = 'block rounded-2xl border-2 bg-white p-4';
          return selected ? (
            <div key={value} className={base + ' border-[var(--me-brand)]'}>
              {content}
            </div>
          ) : (
            <a
              key={value}
              className={
                base + ' border-[var(--me-line)] hover:border-[var(--me-brand)]'
              }
              href={`/api/theme?value=${value}&redirect=${encodedRedirect}`}
            >
              {content}
            </a>
          );
        })}
      </div>
      <p className='mt-5 flex gap-2 text-sm text-[var(--me-ink-2)]'>
        <Monitor size={18} className='shrink-0' />
        Switching themes reloads the page. Save any edits first. This browser
        remembers your choice for a year.
      </p>
    </div>
  );
}
