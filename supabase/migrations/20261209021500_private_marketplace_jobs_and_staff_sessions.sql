-- Keep private job rows with job participants. Discovery uses server-side
-- verification and a separate preview response.
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_merged_select_49214f8cf3e9df480f55df7fd5ba0ed1" ON public.jobs;
CREATE POLICY jobs_participants_select ON public.jobs
  FOR SELECT TO authenticated
  USING (
    homeowner_id = (SELECT auth.uid())
    OR payer_user_id = (SELECT auth.uid())
    OR contractor_id = (SELECT auth.uid())
    OR public.is_admin((SELECT auth.uid()))
  );

-- Job commands, including contractor actions, use authorized server services.
DROP POLICY IF EXISTS jobs_update_policy ON public.jobs;
REVOKE UPDATE ON public.jobs FROM PUBLIC, anon, authenticated;

DO $$
DECLARE columns text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO columns
  FROM pg_attribute
  WHERE attrelid = 'public.jobs'::regclass AND attnum > 0 AND NOT attisdropped;
  EXECUTE format('REVOKE UPDATE (%s) ON public.jobs FROM PUBLIC, anon, authenticated', columns);
END;
$$;

-- Provider JWTs are accepted only for customer and contractor mobile sessions.
CREATE OR REPLACE FUNCTION public.verified_mobile_session_context(p_user_id uuid, p_session_id uuid, p_issued_at bigint)
RETURNS TABLE(profile_role text, first_name text, last_name text, session_start_ms numeric, last_activity_ms numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT p.role, p.first_name, p.last_name,
    extract(epoch FROM s.created_at)*1000,
    extract(epoch FROM coalesce(s.refreshed_at AT TIME ZONE 'UTC',s.created_at))*1000
  FROM auth.sessions s JOIN public.profiles p ON p.id=s.user_id
  WHERE s.id=p_session_id AND s.user_id=p_user_id
    AND p.deleted_at IS NULL
    AND (s.not_after IS NULL OR s.not_after>now())
    AND (p.tokens_revoked_at IS NULL OR (
      s.created_at>=p.tokens_revoked_at
      AND to_timestamp(p_issued_at)>=date_trunc('second',p.tokens_revoked_at)
    ))
    AND p.role IN ('homeowner','contractor');
$$;

REVOKE ALL ON FUNCTION public.verified_mobile_session_context(uuid,uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.verified_mobile_session_context(uuid,uuid,bigint) TO service_role;

-- Direct provider access must show its own second-factor proof.
CREATE OR REPLACE FUNCTION public.is_admin(check_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(auth.jwt()->>'aal' = 'aal2', false)
    AND check_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = check_user_id AND role = 'admin' AND deleted_at IS NULL
    );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.is_admin(auth.uid());
$$;
