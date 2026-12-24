import {
  jobFundingAgreementSchema,
  type JobFundingAgreement,
} from '@mintenance/api-contracts';
import { BadRequestError } from '@/lib/errors/api-error';

export function gbpMinor(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const raw = String(value);
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

type AgreedContract = {
  id: string;
  amount: unknown;
  contract_version: number | null;
  cancellation_requested_at: string | null;
  status: string;
  terms?: unknown;
};

/** Client UX guard. The database repeats the check under the job lock. */
export function fundingAgreement(
  contract: AgreedContract,
  bid: { id: string; amount: unknown },
  requested?: { amount: number; agreement?: JobFundingAgreement }
) {
  if (contract.cancellation_requested_at)
    throw new BadRequestError(
      'Payment paused while support reviews the cancellation notice.'
    );
  const linkedBid = (contract.terms as { bid_id?: unknown } | null)?.bid_id;
  const parsed = jobFundingAgreementSchema.safeParse({
    schemaVersion: 1,
    contractId: contract.id,
    contractVersion: contract.contract_version,
    bidId: bid.id,
    grossMinor: gbpMinor(contract.amount),
    currency: 'gbp',
  });
  if (
    !parsed.success ||
    contract.status !== 'accepted' ||
    (linkedBid != null && linkedBid !== bid.id) ||
    parsed.data.grossMinor !== gbpMinor(bid.amount)
  )
    throw new BadRequestError(
      'The signed agreement and accepted quote need review. Contact support before paying.'
    );
  const current = parsed.data;
  const supplied = requested?.agreement;
  if (
    requested &&
    (gbpMinor(requested.amount) !== current.grossMinor ||
      (supplied &&
        (supplied.contractId !== current.contractId ||
          supplied.contractVersion !== current.contractVersion ||
          supplied.bidId !== current.bidId ||
          supplied.grossMinor !== current.grossMinor)))
  ) {
    throw new BadRequestError(
      'The payment details changed. Refresh and review the current agreement before paying.'
    );
  }
  return current;
}
