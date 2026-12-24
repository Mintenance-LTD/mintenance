-- Read only. Run as a database operator after the agreement guard migration,
-- before enabling funding and scheduled releases. Each row needs investigation.
-- Compare to the signed snapshot and the provider ledger. Never rewrite the
-- consented price or restore credit solely from this report.
WITH current_agreements AS (
 SELECT c.job_id,c.id AS contract_id,c.contract_version,c.amount,
   c.cancellation_requested_at IS NOT NULL AND NOT EXISTS(
     SELECT FROM public.support_tickets t WHERE t.cancellation_contract_id=c.id AND t.cancellation_decision IS NOT NULL
   ) AS unclassified_cancellation,
   c.homeowner_signed_at,c.contractor_signed_at,b.id AS bid_id,b.amount AS bid_amount,
   c.terms->>'bid_id' AS linked_bid
 FROM public.contracts c LEFT JOIN public.bids b
   ON b.job_id=c.job_id AND b.contractor_id=c.contractor_id AND b.status='accepted'
 WHERE c.status='accepted'
)
SELECT c.job_id,c.contract_id,c.contract_version,
  CASE
   WHEN c.unclassified_cancellation THEN 'Cancellation requires classification'
   WHEN c.homeowner_signed_at IS NULL OR c.contractor_signed_at IS NULL THEN 'Incomplete signatures'
   ELSE 'Signed price or bid identity differs'
  END AS review_reason
FROM current_agreements c
WHERE c.homeowner_signed_at IS NULL OR c.contractor_signed_at IS NULL OR
  c.bid_id IS NULL OR c.amount IS DISTINCT FROM c.bid_amount OR coalesce(c.amount,0)<=0 OR
  c.contract_version IS NULL OR (c.linked_bid IS NOT NULL AND c.linked_bid<>c.bid_id::text) OR
  c.unclassified_cancellation;

-- Reconcile uncertain bank outcomes before authorizing a retry. A recorded
-- transfer must never be replaced by a fresh provider operation.
WITH active_payments AS (
SELECT e.job_id,e.id AS escrow_id,e.status,e.admin_hold_status,e.auto_release_enabled,
 nullif(e.payment_intent_id,'') IS NOT NULL AS has_payment_intent,
 CASE WHEN c.id IS NULL OR b.id IS NULL THEN 'No matching agreement and bid'
      WHEN c.homeowner_signed_at IS NULL OR c.contractor_signed_at IS NULL THEN 'Incomplete signatures'
      WHEN c.contractor_id IS DISTINCT FROM b.contractor_id OR c.contractor_id IS DISTINCT FROM e.payee_id OR
           j.contractor_id IS DISTINCT FROM e.payee_id OR coalesce(j.payer_user_id,j.homeowner_id) IS DISTINCT FROM e.payer_id
        THEN 'Funding parties differ'
      WHEN e.amount IS DISTINCT FROM c.amount OR e.amount IS DISTINCT FROM b.amount THEN 'Gross differs'
      WHEN coalesce(r.contract_version::text,e.metadata->>'contract_version','1') IS DISTINCT FROM c.contract_version::text
        THEN 'Funding revision differs'
      WHEN EXISTS (SELECT FROM public.escrow_transfer_attempts a WHERE a.escrow_id=e.id
        AND (a.transfer_id IS NULL OR e.approval_source IS NULL OR e.status='release_pending'))
        THEN 'Payout attempt needs evidence or provider reconciliation'
 END AS review_reason
FROM public.escrow_transactions e
LEFT JOIN public.jobs j ON j.id=e.job_id
LEFT JOIN public.contracts c ON c.job_id=e.job_id AND c.status='accepted' AND c.id::text=e.metadata->>'contract_id'
LEFT JOIN public.bids b ON b.job_id=e.job_id AND b.status='accepted' AND b.id::text=e.metadata->>'bid_id'
LEFT JOIN public.payment_funding_reservations r ON r.escrow_id=e.id
WHERE e.status IN ('pending','held','awaiting_homeowner_approval','pending_review','release_pending')
)
SELECT * FROM active_payments WHERE review_reason IS NOT NULL;
