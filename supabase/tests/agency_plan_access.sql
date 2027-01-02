-- Run as the migration owner on a disposable migrated QA database.
-- All rows are synthetic. Do not remove the transaction or final rollback.
BEGIN;
DO $$
DECLARE
  person text;
  email_address text;
  actor uuid;
  sponsor uuid;
  staff uuid;
  reporter uuid;
  home uuid := gen_random_uuid();
  workspace uuid;
  ticket uuid := gen_random_uuid();
  offer uuid := gen_random_uuid();
BEGIN
  FOREACH person IN ARRAY ARRAY['sponsor','staff','reporter'] LOOP
    email_address := 'guard-' || gen_random_uuid()::text || '@example.invalid';
    actor := public.issue_registration_admission(email_address,'fixture');
    INSERT INTO auth.users(id,email,email_confirmed_at,role,aud,raw_app_meta_data,raw_user_meta_data)
      VALUES(actor,email_address,now(),'authenticated','authenticated',
        '{"provider":"email","providers":["email"]}','{"role":"homeowner"}');
    INSERT INTO public.profiles(id,email,role) VALUES(actor,email_address,'homeowner')
      ON CONFLICT (id) DO NOTHING;
    PERFORM set_config('qa.' || person,actor::text,true);
  END LOOP;
  sponsor := current_setting('qa.sponsor')::uuid;
  staff := current_setting('qa.staff')::uuid;
  reporter := current_setting('qa.reporter')::uuid;
  INSERT INTO public.properties(id,owner_id,property_name,address,property_type)
    VALUES(home,sponsor,'Home','Synthetic 1','rental');
  BEGIN
    INSERT INTO public.properties(owner_id,property_name,address,property_type)
      VALUES(sponsor,'Extra','Synthetic 2','rental');
    RAISE EXCEPTION 'Free owner exceeded one property';
  EXCEPTION WHEN SQLSTATE 'PPL01' THEN NULL; END;

  INSERT INTO public.homeowner_subscriptions(id,homeowner_id,plan_type,status,current_period_end)
    VALUES(offer,sponsor,'landlord','active',NULL);
  INSERT INTO public.properties(owner_id,property_name,address,property_type)
    SELECT sponsor,'Rental ' || n,'Synthetic ' || n,'rental' FROM generate_series(2,25) n;
  BEGIN
    INSERT INTO public.properties(owner_id,property_name,address,property_type)
      VALUES(sponsor,'Extra','Synthetic 26','rental');
    RAISE EXCEPTION 'Landlord exceeded 25 properties';
  EXCEPTION WHEN SQLSTATE 'PPL01' THEN NULL; END;
  BEGIN
    PERFORM public.setup_portfolio_workspace(sponsor,home,NULL,'Premature workspace');
    RAISE EXCEPTION 'Landlord created a shared workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  UPDATE public.homeowner_subscriptions SET plan_type = 'agency',status = 'trial',
    current_period_end = now() + interval '30 days', cancel_at_period_end = true WHERE id = offer;
  INSERT INTO public.properties(owner_id,property_name,address,property_type)
    VALUES(sponsor,'Extra','Synthetic 26','rental');
  workspace := public.setup_portfolio_workspace(sponsor,home,NULL,'Synthetic agency');
  INSERT INTO public.organization_memberships(org_id,user_id,org_role,status)
    VALUES(workspace,staff,'manager','active'),(workspace,reporter,'tenant','active');
  INSERT INTO public.maintenance_tickets(id,org_id,property_id,reported_by,title,description)
    VALUES(ticket,workspace,home,reporter,'Test report','Synthetic safety check');
  INSERT INTO public.ticket_updates(ticket_id,author_id,body,visibility)
    VALUES(ticket,staff,'Staff only','internal'),(ticket,staff,'Visible reply','tenant_visible');
  PERFORM set_config('qa.home',home::text,true);
  PERFORM set_config('qa.workspace',workspace::text,true);
  PERFORM set_config('qa.ticket',ticket::text,true);
  PERFORM set_config('qa.offer',offer::text,true);
  PERFORM set_config('request.jwt.claim.sub',staff::text,true);
END;
$$;

SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.properties WHERE id=current_setting('qa.home')::uuid)
    OR NOT EXISTS (SELECT 1 FROM public.maintenance_tickets WHERE id=current_setting('qa.ticket')::uuid)
    OR NOT EXISTS (SELECT 1 FROM public.ticket_updates WHERE ticket_id=current_setting('qa.ticket')::uuid AND visibility='internal')
  THEN RAISE EXCEPTION 'Agency trial did not cover active staff'; END IF;
  IF has_table_privilege('authenticated','public.organizations','INSERT')
    OR has_table_privilege('authenticated','public.property_team_members','UPDATE')
    OR has_table_privilege('authenticated','public.organization_invitations','INSERT')
    OR NOT has_table_privilege('authenticated','public.organization_memberships','SELECT')
  THEN RAISE EXCEPTION 'Unexpected client grants'; END IF;
END;
$$;
RESET ROLE;

-- A newer canceled row must win over the still-future trial.
INSERT INTO public.homeowner_subscriptions(homeowner_id,plan_type,status,current_period_end,created_at)
  VALUES(current_setting('qa.sponsor')::uuid,'agency','canceled',now()+interval '30 days',now()+interval '1 second');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.properties WHERE id=current_setting('qa.home')::uuid)
    OR EXISTS (SELECT 1 FROM public.maintenance_tickets WHERE id=current_setting('qa.ticket')::uuid)
    OR EXISTS (SELECT 1 FROM public.ticket_updates WHERE ticket_id=current_setting('qa.ticket')::uuid)
  THEN RAISE EXCEPTION 'A superseded Agency plan still covered staff'; END IF;
  PERFORM set_config('request.jwt.claim.sub',current_setting('qa.reporter'),true);
  IF NOT EXISTS (SELECT 1 FROM public.maintenance_tickets WHERE id=current_setting('qa.ticket')::uuid)
    OR NOT EXISTS (SELECT 1 FROM public.ticket_updates WHERE ticket_id=current_setting('qa.ticket')::uuid AND visibility='tenant_visible')
    OR EXISTS (SELECT 1 FROM public.ticket_updates WHERE ticket_id=current_setting('qa.ticket')::uuid AND visibility='internal')
  THEN RAISE EXCEPTION 'Reporter visibility changed after lapse'; END IF;
  PERFORM set_config('request.jwt.claim.sub',current_setting('qa.sponsor'),true);
  IF (SELECT count(*) FROM public.properties WHERE owner_id=auth.uid()) <> 26
  THEN RAISE EXCEPTION 'Owner lost access to existing properties'; END IF;
END;
$$;
RESET ROLE;
INSERT INTO public.early_access_grants(user_id,role,grant_type)
  VALUES(current_setting('qa.sponsor')::uuid,'homeowner','max_subscription_features');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub',current_setting('qa.staff'),true);
  IF NOT EXISTS (SELECT 1 FROM public.properties WHERE id=current_setting('qa.home')::uuid)
  THEN RAISE EXCEPTION 'Founder grant did not restore valid staff access'; END IF;
END;
$$;
RESET ROLE;
ROLLBACK;
