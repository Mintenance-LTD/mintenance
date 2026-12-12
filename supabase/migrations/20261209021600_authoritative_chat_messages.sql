-- Match the API rule for text, attachment-only, and captioned messages.
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_content_length,
  DROP CONSTRAINT IF EXISTS messages_content_length_check,
  ADD CONSTRAINT messages_content_or_attachment_check CHECK (
    char_length(content) <= 2000
    AND (char_length(btrim(content)) > 0 OR nullif(btrim(attachment_url), '') IS NOT NULL)
  ) NOT VALID;

-- Older rows are grandfathered until verified. New and edited rows use the
-- current checks, and all new sends go through the authorized message service.
DROP POLICY IF EXISTS messages_insert_policy ON public.messages;
REVOKE INSERT ON public.messages FROM PUBLIC, anon, authenticated;

DO $$
DECLARE columns text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO columns
  FROM pg_attribute
  WHERE attrelid = 'public.messages'::regclass AND attnum > 0 AND NOT attisdropped;
  EXECUTE format('REVOKE INSERT (%s) ON public.messages FROM PUBLIC, anon, authenticated', columns);
END;
$$;

-- Trigger-only functions are invoked by existing triggers. Remove direct
-- execution grants on application-owned functions in both environments.
DO $$
DECLARE trigger_function regprocedure;
BEGIN
  FOR trigger_function IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', trigger_function);
  END LOOP;
END;
$$;
