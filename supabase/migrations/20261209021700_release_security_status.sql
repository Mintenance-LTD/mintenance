-- Read-only release assertions for the service-role deployment preflight.
CREATE FUNCTION public.release_security_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'jobs_rls', (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = 'public.jobs'::regclass)
      AND EXISTS (SELECT FROM pg_catalog.pg_policy WHERE polrelid = 'public.jobs'::regclass
        AND polname = 'jobs_participants_select')
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_policy WHERE polrelid = 'public.jobs'::regclass
        AND polcmd IN ('r', '*') AND polname <> 'jobs_participants_select'),
    'job_updates', NOT has_any_column_privilege('authenticated', 'public.jobs', 'UPDATE')
      AND NOT has_any_column_privilege('anon', 'public.jobs', 'UPDATE'),
    'message_inserts', NOT has_any_column_privilege('authenticated', 'public.messages', 'INSERT')
      AND NOT has_any_column_privilege('anon', 'public.messages', 'INSERT'),
    'private_storage', (
      SELECT count(*) = 5 AND NOT bool_or(public)
      FROM storage.buckets
      WHERE id IN ('job-attachments', 'property-documents', 'contractor-documents',
        'assessment-photos', 'tenant-report-photos')
    ),
    'private_rpc', NOT has_function_privilege('anon', 'public.verified_mobile_session_context(uuid,uuid,bigint)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.verified_mobile_session_context(uuid,uuid,bigint)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.can_attach_message_file(text,uuid,uuid)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.can_attach_message_file(text,uuid,uuid)', 'EXECUTE'),
    'visit_conflicts', (
      SELECT count(*) = 2 AND bool_and(position('PT409' IN p.prosrc) > 0)
      FROM pg_catalog.pg_proc p
      WHERE p.oid IN (
        to_regprocedure('public.update_contractor_appointment(uuid,uuid,jsonb)'),
        to_regprocedure('public.respond_to_visit(uuid,uuid,date,time,time,text)')
      )
    )
  );
$$;

REVOKE ALL ON FUNCTION public.release_security_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_security_status() TO service_role;
NOTIFY pgrst, 'reload schema';
