import { serverSupabase } from '@/lib/api/supabaseServer';
import { BadRequestError } from '@/lib/errors/api-error';
import { hasEarlyStartRequest } from './early-start';
import { workStartRestriction } from './work-start';

/**
 * Call only after checking job access. Read all active payments server-side
 * so a hidden review row cannot be mistaken for an unrestricted payment.
 * The start endpoint also verifies captured funds directly with the provider.
 */
export async function requireWorkClearance(job: {
  id: string;
  status: string;
  contractor_id: string | null;
}) {
  if (job.status !== 'assigned' || !job.contractor_id) {
    throw new BadRequestError('Work can only begin on an assigned job');
  }

  const { data: contract, error: contractError } = await serverSupabase
    .from('contracts')
    .select(
      'id, status, contractor_id, homeowner_signed_at, contractor_signed_at, cancellation_deadline, cancellation_requested_at'
    )
    .eq('job_id', job.id)
    .eq('status', 'accepted')
    .single();

  if (
    contractError ||
    !contract?.homeowner_signed_at ||
    !contract.contractor_signed_at ||
    contract.contractor_id !== job.contractor_id
  ) {
    throw new BadRequestError(
      'Contract must be signed by both parties before starting the job'
    );
  }

  const earlyStart =
    !contract.cancellation_requested_at &&
    Date.now() < Date.parse(contract.cancellation_deadline ?? '') &&
    (await hasEarlyStartRequest(contract.id));
  const restriction = workStartRestriction(contract, earlyStart);
  if (restriction) throw new BadRequestError(restriction);

  // There must be exactly one active payment. Never pick an arbitrary
  // held row if another payment on the same job is under review.
  const { data: escrow, error: escrowError } = await serverSupabase
    .from('escrow_transactions')
    .select('id, status, payee_id, admin_hold_status')
    .eq('job_id', job.id)
    .in('status', [
      'pending',
      'held',
      'pending_review',
      'disputed',
      'release_pending',
      'awaiting_homeowner_approval',
    ])
    .single();
  if (escrowError || !escrow || escrow.payee_id !== job.contractor_id) {
    throw new BadRequestError(
      'Payment must be secured in escrow before starting the job'
    );
  }
  if (
    escrow.status !== 'held' ||
    ![null, 'none', 'released', 'admin_approved'].includes(
      escrow.admin_hold_status
    )
  ) {
    throw new BadRequestError(
      'Payment is not cleared for work. Wait for confirmation before starting.'
    );
  }

  return { contractId: contract.id, escrowId: escrow.id };
}
