import type React from 'react';
const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--me-ink-2)',
  marginBottom: 6,
};

export const errorTextStyle: React.CSSProperties = {
  margin: '6px 0 0',
  fontSize: 12,
  color: 'var(--me-err-fg)',
};

/** Labelled wrapper — keeps the per-field markup consistent + short. */
export function Field({
  id,
  label,
  error,
  optional,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label htmlFor={id} style={labelStyle}>
        {label}
        {optional && (
          <span style={{ color: 'var(--me-ink-3)', fontWeight: 500 }}>
            {' '}
            (optional)
          </span>
        )}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} style={errorTextStyle} role='alert'>
          {error}
        </p>
      )}
    </div>
  );
}
