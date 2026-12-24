import { serverSupabase } from '@/lib/api/supabaseServer';

export async function isMarketplaceContractor(
  userId: string
): Promise<boolean> {
  const { data, error } = await serverSupabase
    .from('profiles')
    .select('verification_status, admin_verified, deleted_at')
    .eq('id', userId)
    .maybeSingle();
  return (
    !error && !!data && !data.deleted_at && hasMarketplaceVerification(data)
  );
}

export function hasMarketplaceVerification(
  profile: {
    verification_status?: string | null;
    admin_verified?: boolean | null;
  } | null
): boolean {
  return (
    profile?.verification_status === 'verified' ||
    profile?.admin_verified === true
  );
}

/** Use an approximately 1 km grid for job previews. */
export function marketplaceCoordinate(value: unknown): number | null {
  if (value == null || value === '') return null;
  const coordinate = Number(value);
  return Number.isFinite(coordinate)
    ? Math.round(coordinate * 100) / 100
    : null;
}

/** Keep only the postal district from the dedicated postcode column. */
export function marketplaceArea(postcode: unknown): string {
  if (typeof postcode !== 'string') return '';
  return (
    postcode
      .trim()
      .toUpperCase()
      .match(/^([A-Z]{1,2}[0-9][A-Z0-9]?)(?: *[0-9][A-Z]{2})?$/)?.[1] ?? ''
  );
}

export const MARKETPLACE_SEARCH_MARGIN_KM = 2;

export function visibleMarketplaceBudget<T>(
  show: boolean | null | undefined,
  amount: T
): T | null {
  return show === true ? amount : null;
}
