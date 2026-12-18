-- Reconcile environments that missed the November admin queue views.
-- Preserve existing views, assignment routines and campaign delivery behaviour.
-- Source definitions from 20261125142028 and 20261125145152.
SET LOCAL lock_timeout = '3s';

DO $repair$
BEGIN
  IF to_regclass('public.admin_verification_queue') IS NULL THEN
    CREATE VIEW public.admin_verification_queue WITH (security_invoker = true) AS
    SELECT p.id, p.email, p.first_name, p.last_name, p.phone, p.role,
           p.company_name, p.license_number, p.insurance_expiry_date,
           p.business_address, p.admin_verified, p.skills, p.rating,
           p.total_jobs_completed, p.city, p.created_at, p.updated_at,
           p.background_check_status,
           GREATEST(identity_doc.created_at, business_doc.created_at, credential.submitted_at) AS latest_evidence_at,
           COALESCE(identity_doc.review_status IN ('pending','approved'), false) AS identity_submitted,
           COALESCE(business_doc.review_status IN ('pending','approved'), false) AS business_submitted,
           CASE
             WHEN p.admin_verified IS TRUE THEN 'verified'
             WHEN p.background_check_status = 'rejected' THEN 'rejected'
             WHEN identity_doc.review_status IN ('pending','approved')
              AND business_doc.review_status IN ('pending','approved') THEN 'ready'
             WHEN credential.submitted_at IS NOT NULL
              AND NULLIF(btrim(p.company_name), '') IS NOT NULL
              AND NULLIF(btrim(p.business_address), '') IS NOT NULL THEN 'ready'
             ELSE 'incomplete'
           END AS queue_status,
           credential.submitted_at IS NOT NULL AS mobile_credential_submitted,
           p.verification_status IS NOT DISTINCT FROM 'pending' AS mobile_review_requested,
           NULLIF(btrim(p.company_name), '') IS NOT NULL
            AND NULLIF(btrim(p.business_address), '') IS NOT NULL AS business_details_submitted
    FROM public.profiles p
    LEFT JOIN LATERAL (
      SELECT d.review_status, d.created_at FROM public.contractor_documents d
      WHERE d.contractor_id = p.id AND d.verification_type = 'identity'
      ORDER BY d.created_at DESC, d.id DESC LIMIT 1
    ) identity_doc ON true
    LEFT JOIN LATERAL (
      SELECT d.review_status, d.created_at FROM public.contractor_documents d
      WHERE d.contractor_id = p.id AND d.verification_type = 'business_licence'
      ORDER BY d.created_at DESC, d.id DESC LIMIT 1
    ) business_doc ON true
    LEFT JOIN LATERAL (
      SELECT max(latest.created_at) AS submitted_at
      FROM (
        SELECT DISTINCT ON (c.register) c.status, c.registration_number, c.created_at, c.expires_at
        FROM public.credential_verifications c
        WHERE c.user_id = p.id
        ORDER BY c.register, c.created_at DESC, c.id DESC
      ) latest
      WHERE latest.status = 'pending'
        AND NULLIF(btrim(latest.registration_number), '') IS NOT NULL
        AND (latest.expires_at IS NULL OR latest.expires_at > now())
    ) credential ON p.verification_status = 'pending'
    WHERE p.role = 'contractor' AND p.deleted_at IS NULL;

    REVOKE ALL ON public.admin_verification_queue FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.admin_verification_queue TO service_role;
  END IF;

  IF to_regclass('public.admin_evidence_review_queue') IS NULL THEN
    CREATE VIEW public.admin_evidence_review_queue WITH (security_invoker = true) AS
    SELECT 'contract'::text AS kind, a.contract_id AS id, a.archived_at,
           COALESCE(r.review_due_at, a.review_due_at) AS review_due_at,
           COALESCE(r.revision, 0) AS revision, COALESCE(r.legal_hold, false) AS legal_hold,
           COALESCE(r.reason, '') AS reason,
           COALESCE(NULLIF(btrim(a.evidence #>> '{contract,title}'), ''), 'Retained contract') AS title
    FROM public.retained_contract_records a
    LEFT JOIN public.evidence_retention_reviews r ON r.record_kind = 'contract' AND r.record_id = a.contract_id
    UNION ALL
    SELECT 'dispute', a.dispute_id, a.archived_at,
           COALESCE(r.review_due_at, a.review_due_at), COALESCE(r.revision, 0),
           COALESCE(r.legal_hold, false), COALESCE(r.reason, ''),
           COALESCE(NULLIF(btrim(j.title), ''), NULLIF(btrim(a.evidence ->> 'dispute_reason'), ''), 'Retained dispute')
    FROM public.retained_dispute_records a
    LEFT JOIN public.evidence_retention_reviews r ON r.record_kind = 'dispute' AND r.record_id = a.dispute_id
    LEFT JOIN public.jobs j ON j.id = a.job_id;

    REVOKE ALL ON public.admin_evidence_review_queue FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.admin_evidence_review_queue TO service_role;
  END IF;

  IF to_regclass('public.admin_communication_delivery_log') IS NULL THEN
    CREATE VIEW public.admin_communication_delivery_log WITH (security_invoker = true) AS
    SELECT o.id, o.subject, o.channel, o.status, o.created_at, o.completed_at,
           o.last_checked_at, o.attempts, o.provider_id, o.last_error,
           COALESCE(o.recipient_email, p.email) AS recipient_email,
           o.recipient_id,
           COALESCE(m.ticket_id::text, substring(o.event_key FROM '^support-(?:assigned|escalated):([0-9a-f-]{36}):')) AS case_reference,
           substring(o.action_url FROM '^/(?:contractor/)?jobs/([0-9a-f-]{36})(?:[/?#]|$)') AS job_reference,
           substring(o.action_url FROM '^/(?:admin/)?disputes/([0-9a-f-]{36})(?:[/?#]|$)') AS dispute_reference
    FROM public.customer_communication_outbox o
    LEFT JOIN public.profiles p ON p.id = o.recipient_id
    LEFT JOIN public.support_messages m ON m.id = (
      substring(o.event_key FROM '^support-(?:reply|inbox):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$')
    )::uuid;

    REVOKE ALL ON public.admin_communication_delivery_log FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON public.admin_communication_delivery_log TO service_role;
  END IF;
END;
$repair$;
