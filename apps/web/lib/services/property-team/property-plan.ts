import { APIError } from '@/lib/errors/api-error';
import { getEffectiveHomeownerTier } from '@/lib/subscription/early-access';

/** Sharing is paid for by the property owner. A staff account's own plan is irrelevant. */
export async function getAgencyOwnerIds(
  ownerIds: string[]
): Promise<Set<string>> {
  const distinct = [...new Set(ownerIds.filter(Boolean))];
  const allowed = new Set<string>();
  // A large portfolio can include many properties from the same owner.
  // Bound concurrent lookups without caching entitlements across requests.
  for (let offset = 0; offset < distinct.length; offset += 10) {
    await Promise.all(
      distinct.slice(offset, offset + 10).map(async (ownerId) => {
        if ((await getEffectiveHomeownerTier(ownerId)) === 'agency')
          allowed.add(ownerId);
      })
    );
  }
  return allowed;
}

/** Call only after verifying property permission (including any platform admin). */
export async function requireLandlordPlan(ownerId: string, actorRole: string) {
  if (actorRole === 'admin') return;
  const tier = await getEffectiveHomeownerTier(ownerId);
  if (tier !== 'agency' && tier !== 'landlord')
    throw new APIError(
      'SUBSCRIPTION_REQUIRED',
      'The property owner needs an active Landlord or Agency plan for this action.',
      402
    );
}
