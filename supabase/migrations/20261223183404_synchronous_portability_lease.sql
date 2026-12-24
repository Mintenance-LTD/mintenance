BEGIN;

-- Serialize only synchronous downloads for the same verified subject. Manual
-- rights requests and all erasure/dispute holds are independent of this lease.
CREATE FUNCTION public.start_synchronous_portability_export(p_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public AS $$
DECLARE
  request_id uuid;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown export subject'; END IF;

  UPDATE public.dsr_requests
  SET status = 'rejected', completed_at = now(), notes = 'Synchronous export lease expired. Retry permitted.'
  WHERE user_id = p_user_id AND requested_by = p_user_id
    AND request_type = 'portability' AND status = 'pending'
    AND notes = 'self-service-portability-v1'
    AND requested_at <= now() - interval '15 minutes';

  IF EXISTS (
    SELECT 1 FROM public.dsr_requests
    WHERE user_id = p_user_id AND requested_by = p_user_id
      AND request_type = 'portability' AND status = 'pending'
      AND notes = 'self-service-portability-v1'
  ) THEN RETURN NULL; END IF;

  INSERT INTO public.dsr_requests(user_id, requested_by, request_type, status, notes)
  VALUES (p_user_id,p_user_id,'portability','pending','self-service-portability-v1')
  RETURNING id INTO request_id;
  RETURN request_id;
END;
$$;
REVOKE ALL ON FUNCTION public.start_synchronous_portability_export(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_synchronous_portability_export(uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
