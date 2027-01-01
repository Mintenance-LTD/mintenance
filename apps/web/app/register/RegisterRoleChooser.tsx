'use client';

import React from 'react';
import Link from 'next/link';
import { Building2, Home, Wrench, type LucideIcon } from 'lucide-react';
import { AGENCY_DEMO_PATH } from '@/lib/marketing/public-journey';
import type { RegistrationChoice } from './useRegisterSubmit';

const ROLES: {
  id: RegistrationChoice;
  icon: LucideIcon;
  title: string;
  sub: string;
}[] = [
  {
    id: 'homeowner',
    icon: Home,
    title: 'Hire trades',
    sub: 'Post jobs, compare bids',
  },
  {
    id: 'contractor',
    icon: Wrench,
    title: 'Work on jobs',
    sub: 'Get matched, win work',
  },
  {
    id: 'agency',
    icon: Building2,
    title: 'Letting agency',
    sub: 'Manage properties and coordinate repairs',
  },
];

export function RegisterRoleChooser({
  value,
  onChange,
  disabled,
  error,
}: {
  value: RegistrationChoice;
  onChange: (role: RegistrationChoice) => void;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <>
      <div
        id='role-label'
        style={{
          fontSize: 12,
          fontWeight: 600,
          color: 'var(--me-ink-2)',
          marginBottom: 6,
        }}
      >
        How will you use Mintenance?
      </div>
      <div
        role='radiogroup'
        aria-labelledby='role-label'
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 10,
          marginBottom: error || value === 'agency' ? 8 : 18,
        }}
      >
        {ROLES.map((r) => {
          const active = value === r.id;
          const Icon = r.icon;
          return (
            <label
              key={r.id}
              className='focus-within:outline-2 focus-within:outline-offset-2'
              style={{
                position: 'relative',
                gridColumn: r.id === 'agency' ? '1 / -1' : undefined,
                textAlign: 'left',
                padding: '14px',
                border: `1.5px solid ${
                  active ? 'var(--me-brand)' : 'var(--me-line)'
                }`,
                background: active
                  ? 'var(--me-brand-soft)'
                  : 'var(--me-surface)',
                borderRadius: 12,
                cursor: disabled ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
              }}
            >
              <input
                type='radio'
                name='signup-intent'
                value={r.id}
                checked={active}
                disabled={disabled}
                onChange={() => onChange(r.id)}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  opacity: 0,
                  cursor: 'inherit',
                }}
              />
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 4,
                }}
              >
                <Icon
                  size={18}
                  style={{ flexShrink: 0 }}
                  aria-hidden='true'
                  color={active ? 'var(--me-brand)' : 'var(--me-ink-2)'}
                />
                <span
                  style={{
                    fontWeight: 600,
                    fontSize: 14,
                    color: 'var(--me-ink)',
                  }}
                >
                  {r.title}
                </span>
              </span>
              <span
                style={{
                  display: 'block',
                  fontSize: 12,
                  color: 'var(--me-ink-3)',
                }}
              >
                {r.sub}
              </span>
            </label>
          );
        })}
      </div>
      {value === 'agency' && (
        <p style={{ marginBottom: 18, fontSize: 14, color: 'var(--me-ink-2)' }}>
          No invitation yet?{' '}
          <Link className='underline font-semibold' href={AGENCY_DEMO_PATH}>
            Request an agency demo
          </Link>
        </p>
      )}
      {error && (
        <p
          role='alert'
          style={{
            margin: '0 0 14px',
            fontSize: 12,
            color: 'var(--me-err-fg)',
          }}
        >
          {error}
        </p>
      )}
    </>
  );
}
