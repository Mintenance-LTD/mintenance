import { z } from 'zod';

// Self-reported onboarding details only. Never used to determine permissions.
export const agencyIntent = z
  .object({
    name: z.string().trim().min(2, 'Enter your agency name').max(100),
    portfolioSize: z
      .number()
      .int()
      .min(1, 'Enter at least one property')
      .max(9999999),
  })
  .strict();

export function readAgencyIntent(metadata?: Record<string, unknown> | null) {
  const result = agencyIntent.safeParse({
    name: metadata?.agency_name,
    portfolioSize: metadata?.agency_portfolio_size,
  });
  return result.success ? result.data : null;
}
