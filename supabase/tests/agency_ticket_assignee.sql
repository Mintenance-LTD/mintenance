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
  FOREACH person IN ARRAY ARRAY['sponsor','staff','reporter','other'] LOOP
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
  INSERT INTO public.homeowner_subscriptions(id,homeowner_id,plan_type,status,current_period_end)
    VALUES(offer,sponsor,'agency','trial',now()+interval '30 days');
  workspace := public.setup_portfolio_workspace(sponsor,home,NULL,'Synthetic agency');
  INSERT INTO public.organization_memberships(org_id,user_id,org_role,status)
    VALUES(workspace,staff,'manager','active'),(workspace,reporter,'tenant','active');
  INSERT INTO public.maintenance_tickets(id,org_id,property_id,reported_by,title,description)
    VALUES(ticket,workspace,home,reporter,'Test report','Synthetic safety check');
  -- An unrelated active employee in a different workspace.
  INSERT INTO public.organizations(id,name,organization_type,created_by)
    VALUES(offer,'Second agency','agency',sponsor);
  INSERT INTO public.organization_memberships(org_id,user_id,org_role,status)
    VALUES(offer,current_setting('qa.other')::uuid,'manager','active');
  PERFORM set_config('qa.home',home::text,true);
  PERFORM set_config('qa.workspace',workspace::text,true);
  PERFORM set_config('qa.ticket',ticket::text,true);
  PERFORM set_config('qa.offer',offer::text,true);
  PERFORM set_config('request.jwt.claim.sub',staff::text,true);
END;
$$;

-- Use the same caller privileges as the authenticated server route.
SET LOCAL ROLE service_role;
DO $$
DECLARE
  sponsor uuid := current_setting('qa.sponsor')::uuid;
  manager uuid := current_setting('qa.staff')::uuid;
  resident uuid := current_setting('qa.reporter')::uuid;
  outsider uuid := current_setting('qa.other')::uuid;
  agency uuid := current_setting('qa.workspace')::uuid;
  repair uuid := current_setting('qa.ticket')::uuid;
  result jsonb;
  target uuid;
BEGIN
  IF has_function_privilege('authenticated','public.update_portfolio_ticket(uuid,uuid,jsonb)','execute')
    OR has_function_privilege('anon','public.update_portfolio_ticket(uuid,uuid,jsonb)','execute')
    THEN RAISE EXCEPTION 'Assignment RPC exposed to public clients'; END IF;
  result := public.update_portfolio_ticket(repair,sponsor,jsonb_build_object(
    'assignedTo',manager,'expectedAssignedTo',NULL));
  IF (result->>'assigned_to')::uuid IS DISTINCT FROM manager OR result->>'status' IS DISTINCT FROM 'open'
    OR NOT EXISTS (SELECT 1 FROM public.ticket_updates WHERE ticket_id=repair AND
      author_id=sponsor AND update_type='assignment' AND visibility='internal')
    THEN RAISE EXCEPTION 'Assignment missing, changed status or exposed history'; END IF;

  BEGIN
    PERFORM public.update_portfolio_ticket(repair,sponsor,'{"assignedTo":null,"expectedAssignedTo":null}');
    RAISE EXCEPTION 'Stale assignment overwrote a newer change';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  FOREACH target IN ARRAY ARRAY[resident,outsider] LOOP
    BEGIN
      PERFORM public.update_portfolio_ticket(repair,manager,jsonb_build_object('assignedTo',target,'status','closed'));
      RAISE EXCEPTION 'Invalid assignee was accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN
      PERFORM public.update_portfolio_ticket(repair,target,'{"assignedTo":null}');
      RAISE EXCEPTION 'Non-staff caller cleared a ticket';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  IF (SELECT count(*) FROM public.ticket_updates WHERE ticket_id=repair) <> 1
    THEN RAISE EXCEPTION 'Failed edits wrote history'; END IF;

  UPDATE public.organization_memberships SET org_role='maintenance_coordinator' WHERE org_id=agency AND user_id=manager;
  result := public.update_portfolio_ticket(repair,manager,jsonb_build_object(
    'assignedTo',sponsor,'expectedAssignedTo',manager,'status','triaged'));
  IF result->>'status' IS DISTINCT FROM 'triaged' OR (result->>'assigned_to')::uuid IS DISTINCT FROM sponsor
    THEN RAISE EXCEPTION 'Combined status and assignment failed'; END IF;

  UPDATE public.organization_memberships SET status='suspended' WHERE org_id=agency AND user_id=manager;
  BEGIN
    PERFORM public.update_portfolio_ticket(repair,sponsor,jsonb_build_object('assignedTo',manager));
    RAISE EXCEPTION 'Suspended assignee accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  result := public.update_portfolio_ticket(repair,sponsor,jsonb_build_object('assignedTo',NULL,'expectedAssignedTo',sponsor));
  IF result->>'assigned_to' IS NOT NULL OR result->>'status' IS DISTINCT FROM 'triaged'
    THEN RAISE EXCEPTION 'Clearing assignment changed unrelated fields'; END IF;

  UPDATE public.homeowner_subscriptions SET status='past_due' WHERE homeowner_id=sponsor;
  BEGIN
    PERFORM public.update_portfolio_ticket(repair,sponsor,jsonb_build_object('assignedTo',sponsor));
    RAISE EXCEPTION 'Expired sponsor assigned a ticket';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT true AS ticket_assignee_checks_passed;
ROLLBACK;
