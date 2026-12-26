// Match the exact classification used by payment reconciliation.
const OWNER_TEST = 'confirmed_owner_test';
const EXCLUSION = 'metadata->>reconciliation_exclusion';

// Use a separate PostgREST .or() alongside the hold filter. A bare neq would
// drop ordinary escrows with a missing key, JSON null or SQL NULL metadata.
export const EXCLUDE_CONFIRMED_OWNER_TESTS =
  `${EXCLUSION}.is.null,${EXCLUSION}.neq.${OWNER_TEST}`;

export function isConfirmedOwnerTest(metadata: unknown): boolean {
  return (
    metadata !== null &&
    typeof metadata === 'object' &&
    'reconciliation_exclusion' in metadata &&
    metadata.reconciliation_exclusion === OWNER_TEST
  );
}
