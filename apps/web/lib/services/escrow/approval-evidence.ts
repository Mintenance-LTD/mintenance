/** Release attempts can replace release_reason. Only a recorded payer decision
 * for this completion can substitute for automated photo checks. */
export interface ApprovalEvidence {
  approval_source?: string | null;
  approval_actor_id?: string | null;
  approved_completed_at?: string | null;
  homeowner_approval: boolean | null;
  homeowner_approval_at?: string | null;
  homeowner_inspection_completed?: boolean | null;
  payer_id?: string | null;
  release_reason?: string | null;
  cooling_off_ends_at?: string | null;
}

export function hasPayerInspection(e: ApprovalEvidence): boolean {
  if (
    e.homeowner_approval !== true ||
    e.homeowner_inspection_completed !== true
  )
    return false;
  if (e.approval_source != null) {
    return (
      e.approval_source === 'inspection' &&
      !!e.homeowner_approval_at &&
      !!e.payer_id &&
      e.approval_actor_id === e.payer_id
    );
  }
  // Legacy retries have a timestamp and inspection flag but no separate source.
  return (
    e.release_reason === 'homeowner_approved' ||
    (e.release_reason === 'auto_release' && !!e.homeowner_approval_at)
  );
}

export function releaseBasis(e: ApprovalEvidence) {
  if (hasPayerInspection(e))
    return e.cooling_off_ends_at ? 'inspection_48h' : 'inspection';
  if (e.approval_source === 'automatic' || e.release_reason === 'auto_approved')
    return 'auto_release_7day';
  return 'release_checks';
}
