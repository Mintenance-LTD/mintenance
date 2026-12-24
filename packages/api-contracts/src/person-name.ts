import { z } from 'zod';

// Store names as text. Escape them at output, without converting an apostrophe
// to an HTML entity in a profile or excluding scripts with combining marks.
export const personName = (field: 'First' | 'Last') =>
  z
    .string()
    .trim()
    .min(1, field + ' name required')
    .max(100, field + ' name too long')
    .regex(
      /^\p{L}[\p{L}\p{M}\p{Zs}.'’ʼ‐‑-]*$/u,
      field + ' name contains invalid characters'
    )
    .transform((name) => name.normalize('NFC'));
