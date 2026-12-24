BEGIN;

-- Reconcile legacy table-wide grants with the production self-service list.
-- Keep existing column restrictions in narrower installations. RLS still
-- limits every direct read to the subject or a verified administrator.
DO $scope$
DECLARE
  had_table_read boolean := has_table_privilege('authenticated','public.profiles','SELECT');
  cols text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ') INTO cols
  FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attnum>0 AND NOT attisdropped;
  REVOKE SELECT ON public.profiles FROM PUBLIC, anon, authenticated;
  EXECUTE 'REVOKE SELECT ('||cols||') ON public.profiles FROM PUBLIC, anon';
  IF had_table_read THEN
    EXECUTE 'REVOKE SELECT ('||cols||') ON public.profiles FROM authenticated';
    SELECT string_agg(quote_ident(attname), ', ') INTO cols
    FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attnum>0 AND NOT attisdropped
    AND attname IN (
      'id','email','role','first_name','last_name','phone','address','profile_image_url',
      'created_at','updated_at','avatar_url','bio','verified','company_name','license_number',
      'insurance_expiry_date','business_address','background_check_status','admin_verified',
      'is_available','is_visible_on_map','rating','total_jobs_completed','city','country',
      'postcode','latitude','longitude','location','skills','portfolio_images','phone_verified',
      'phone_verified_at','onboarding_completed','onboarding_completed_at','trial_started_at',
      'trial_ends_at','subscription_status','settings','notification_preferences','hourly_rate',
      'years_experience','verification_status','profile_photo_is_selfie'
    );
    EXECUTE 'GRANT SELECT ('||cols||') ON public.profiles TO authenticated';
  END IF;
END $scope$;

-- Do not OR the administrator's direct policy into the restricted view.
ALTER POLICY profiles_select ON public.profiles TO authenticated;

-- Service-only joins on payments and message threads need customer names.
-- Direct API users see themselves and discoverable trade profiles only.
-- Preserve the published default for existing contractors and honour opt-out.
ALTER POLICY profiles_directory_read ON public.profiles TO profile_directory_reader
USING (
  deleted_at IS NULL AND (
    id=(SELECT auth.uid())
    OR (role='contractor' AND coalesce(settings #>> '{privacy,profileVisible}','true')='true'
      AND coalesce(settings #>> '{privacy,profile_visible}','true')='true')
    OR ((SELECT auth.role())='service_role' AND role::text IN ('homeowner','tenant'))
  )
);

-- Apply only with an invitation import and a tested recovery route. A grant
-- is consumed transactionally by Auth, including direct native signups.
CREATE SCHEMA registration_control;
REVOKE ALL ON SCHEMA registration_control FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE registration_control.invitations (
  email text PRIMARY KEY CHECK (email=lower(btrim(email)) AND length(email) BETWEEN 3 AND 320),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz
);
ALTER TABLE registration_control.invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON registration_control.invitations FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION registration_control.require_invitation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $guard$
BEGIN
  -- Supabase Auth sets invited_at for an administrator-issued invitation.
  -- Never infer approval from raw_user_meta_data or a requested role.
  IF NEW.invited_at IS NOT NULL THEN RETURN NEW; END IF;
  UPDATE registration_control.invitations SET consumed_at=statement_timestamp()
    WHERE email=lower(btrim(NEW.email)) AND expires_at>statement_timestamp()
    AND consumed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active beta invitation is required' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION registration_control.require_invitation() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER mintenance_invited_signup BEFORE INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION registration_control.require_invitation();

NOTIFY pgrst,'reload schema';
COMMIT;
