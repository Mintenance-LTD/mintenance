export interface ClearanceOverrides {
  contractData?: Record<string, unknown> | null;
  escrowData?: Record<string, unknown> | null;
  escrowError?: unknown;
}

/** Repeated reads reflect changes made while provider verification runs. */
export function workClearanceQuery(
  table: 'contracts' | 'escrow_transactions',
  overrides: ClearanceOverrides = {}
) {
  const contract =
    overrides.contractData === null
      ? null
      : {
          id: 'contract-1',
          contractor_id: 'contractor-1',
          status: 'accepted',
          homeowner_signed_at: '2019-12-01T10:00:00Z',
          contractor_signed_at: '2019-12-01T12:00:00Z',
          cancellation_deadline: '2020-01-01T00:00:00Z',
          cancellation_requested_at: null,
          ...overrides.contractData,
        };
  const payment =
    overrides.escrowData === null
      ? null
      : {
          id: 'escrow-1',
          payee_id: 'contractor-1',
          status: 'held',
          admin_hold_status: null,
          ...overrides.escrowData,
        };
  const query = {
    select: () => query,
    eq: () => query,
    in: () => query,
    single: async () =>
      table === 'contracts'
        ? { data: contract, error: null }
        : { data: payment, error: overrides.escrowError ?? null },
  };
  return query;
}
