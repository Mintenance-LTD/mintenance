BEGIN;

-- No client or API worker may directly rewrite shared conversations.
REVOKE ALL ON FUNCTION public.anonymize_user_data(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- A provider timeout does not mean the email failed. A duplicate claim,
-- including an uncheckpointed "sending" claim, is never sent automatically.
CREATE TABLE public.optional_mail_deliveries (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  campaign text NOT NULL CHECK (campaign IN ('anniversary', 'job_digest')),
  period_start date NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending','suppressed','sent','failed','unknown','retryable')),
  PRIMARY KEY (user_id, campaign, period_start)
);
ALTER TABLE public.optional_mail_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.optional_mail_deliveries FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE (status) ON public.optional_mail_deliveries TO service_role;

-- Keyset paging and a single entitlement lookup for a whole page. A retry
-- can start at the beginning and skip all durable claims for the period.
CREATE FUNCTION public.optional_mail_candidates(
  p_campaign text, p_period date, p_after uuid, p_early_access boolean
) RETURNS TABLE (id uuid, first_name text, created_at timestamptz,
  total_jobs_completed integer, rating numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
  SELECT p.id, p.first_name::text, p.created_at, p.total_jobs_completed, p.rating
  FROM public.profiles p
  WHERE (p_after IS NULL OR p.id > p_after)
    AND p.role = 'contractor' AND p.deleted_at IS NULL
    AND p.notification_preferences @> '{"marketingEmails":true}'::jsonb
    AND NOT EXISTS (
      SELECT 1 FROM public.optional_mail_deliveries d
      WHERE d.user_id = p.id AND d.campaign = p_campaign AND d.period_start = p_period
    )
    AND (
      (p_campaign = 'anniversary'
        AND (p.created_at AT TIME ZONE 'UTC')::date <= p_period - interval '1 year'
        AND to_char(p.created_at AT TIME ZONE 'UTC','MM-DD') = to_char(p_period,'MM-DD'))
      OR
      (p_campaign = 'job_digest' AND p.onboarding_completed
        AND (p.admin_verified OR p.verification_status = 'verified')
        AND ((p_early_access AND EXISTS (
          SELECT 1 FROM public.early_access_grants g
          WHERE g.user_id = p.id AND g.role = 'contractor' AND g.grant_type = 'max_subscription_features'
        )) OR (
          SELECT s.plan_type FROM public.contractor_subscriptions s
          WHERE s.contractor_id = p.id AND s.status IN ('active','trial')
          ORDER BY s.created_at DESC, s.id DESC LIMIT 1
        ) IN ('professional','enterprise')))
    )
  ORDER BY p.id LIMIT 50;
$$;
REVOKE ALL ON FUNCTION public.optional_mail_candidates(text,date,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.optional_mail_candidates(text,date,uuid,boolean) TO service_role;
-- Only the server can activate newsletter addresses. Anonymous requests
-- use the newsletter route and never overwrite a previous opt-out.
REVOKE INSERT, UPDATE, DELETE ON public.newsletter_subscriptions FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
