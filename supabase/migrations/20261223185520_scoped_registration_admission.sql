BEGIN;

-- A GoTrue admin createUser request can supply an ID. Reserve that exact
-- ID and address for five minutes, never an address-wide staff exemption.
CREATE TABLE registration_control.provisioning (
  expected_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  approved_by uuid,
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp() + interval '5 minutes')
);
ALTER TABLE registration_control.provisioning ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON registration_control.provisioning FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX registration_provisioning_expiry ON registration_control.provisioning (expires_at);
ALTER TABLE registration_control.invitations
  ADD COLUMN invitation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN issued_by uuid,
  ADD COLUMN revoked_by uuid;

CREATE FUNCTION public.issue_registration_admission(p_email text, p_purpose text, p_admin uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $issue$
DECLARE
  address text := lower(btrim(p_email));
  reservation uuid;
BEGIN
  IF address IS NULL OR length(address)>320 THEN
    RAISE EXCEPTION 'Invalid registration address' USING ERRCODE='22023';
  END IF;
  IF p_purpose='staff' THEN
    IF address !~ '^[^[:space:]@]+@mintenance[.]co[.]uk$' OR NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id=p_admin AND role='admin' AND deleted_at IS NULL
    ) THEN RAISE EXCEPTION 'Staff provisioning denied' USING ERRCODE='42501'; END IF;
  ELSIF p_purpose='fixture' AND p_admin IS NULL AND (
    address ~ '^itest_[a-f0-9-]{36}@test[.]local$'
    OR address ~ '^guard-[a-f0-9-]{36}@example[.]invalid$'
    OR address ~ '^test-(homeowner|contractor|contractor-no-location|admin)@example[.]com$'
  ) THEN
    NULL;
  ELSIF p_purpose='browser_fixture' AND p_admin IS NULL AND address ~ '^test[0-9]{14,17}@example[.]com$' THEN
    -- Browser coverage must exercise real signup. GoTrue generates the ID
    -- for this path. Never overwrite an existing grant or send fixture mail.
    INSERT INTO registration_control.invitations(email,expires_at)
    VALUES (address,statement_timestamp()+interval '5 minutes')
    RETURNING invitation_id INTO reservation;
    RETURN reservation;
  ELSE
    RAISE EXCEPTION 'Registration provisioning denied' USING ERRCODE='42501';
  END IF;
  DELETE FROM registration_control.provisioning WHERE expires_at<=statement_timestamp();
  INSERT INTO registration_control.provisioning(email,approved_by) VALUES(address,p_admin)
    RETURNING expected_id INTO reservation;
  RETURN reservation;
END $issue$;
REVOKE ALL ON FUNCTION public.issue_registration_admission(text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.issue_registration_admission(text,text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION registration_control.require_invitation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $guard$
BEGIN
  -- Only Auth can set the native administrator-invite attribute. Metadata,
  -- requested role, email domain and fixture-looking addresses grant nothing.
  IF NEW.invited_at IS NOT NULL THEN RETURN NEW; END IF;
  DELETE FROM registration_control.provisioning grant_row
  WHERE expected_id=NEW.id AND email=lower(btrim(NEW.email))
    AND expires_at>statement_timestamp() AND (
      approved_by IS NULL OR EXISTS (
        SELECT 1 FROM public.profiles p WHERE p.id=grant_row.approved_by AND p.role='admin' AND p.deleted_at IS NULL
      )
    );
  IF FOUND THEN RETURN NEW; END IF;
  UPDATE registration_control.invitations SET consumed_at=statement_timestamp()
    WHERE email=lower(btrim(NEW.email)) AND expires_at>statement_timestamp()
    AND consumed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active beta invitation is required' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION registration_control.require_invitation() FROM PUBLIC,anon,authenticated,service_role;

-- Only an authenticated, recently verified administrator can reach the
-- corresponding route. Keep the actor, grant and delivery in one transaction.
CREATE FUNCTION public.manage_beta_invitation(p_email text,p_action text,p_admin uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $invite$
DECLARE
  address text := lower(btrim(p_email));
  invitation uuid;
  expiry timestamptz := statement_timestamp()+interval '7 days';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_admin AND role='admin' AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Invitation approval denied' USING ERRCODE='42501';
  END IF;
  IF address IS NULL OR length(address)>320 OR address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Invalid registration address' USING ERRCODE='22023';
  END IF;
  IF p_action='issue' THEN
    IF EXISTS (SELECT FROM auth.users WHERE lower(email)=address) THEN
      RAISE EXCEPTION 'Account already exists' USING ERRCODE='23505';
    END IF;
    INSERT INTO registration_control.invitations AS existing(email,expires_at,issued_by)
      VALUES (address,expiry,p_admin)
      ON CONFLICT(email) DO UPDATE SET invitation_id=excluded.invitation_id, issued_by=p_admin,
        expires_at=expiry, revoked_at=NULL, revoked_by=NULL, consumed_at=NULL
        WHERE existing.revoked_at IS NOT NULL OR existing.expires_at<=statement_timestamp()
      RETURNING invitation_id INTO invitation;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invitation already issued' USING ERRCODE='23505';
    END IF;
    INSERT INTO public.customer_communication_outbox(event_key,recipient_email,channel,subject,body,action_url)
    VALUES('beta-invitation:'||invitation,address,'email','Your invitation to Mintenance',
      'You are invited to the Mintenance beta. Visit https://mintenance.co.uk/register with this email address before '
      ||to_char(expiry AT TIME ZONE 'UTC','DD Mon YYYY HH24:MI')||' UTC. If you did not request access, ignore this email.',
      '/register');
  ELSIF p_action='revoke' THEN
    UPDATE registration_control.invitations SET revoked_at=statement_timestamp(), revoked_by=p_admin
    WHERE email=address AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>statement_timestamp()
    RETURNING invitation_id INTO invitation;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No active invitation' USING ERRCODE='P0002';
    END IF;
    UPDATE public.customer_communication_outbox SET status='needs_review', last_error='Invitation revoked. Do not resend.'
    WHERE event_key='beta-invitation:'||invitation AND status='pending';
  ELSE
    RAISE EXCEPTION 'Invalid invitation action' USING ERRCODE='22023';
  END IF;
  RETURN invitation;
END $invite$;
REVOKE ALL ON FUNCTION public.manage_beta_invitation(text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.manage_beta_invitation(text,text,uuid) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
