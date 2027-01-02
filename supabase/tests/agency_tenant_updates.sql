-- Migration owner, disposable QA database only. Synthetic rows, no deliveries.
BEGIN;
DO $$
DECLARE
  person text;
  email_address text;
  actor uuid;
  sponsor uuid;
  staff uuid;
  resident uuid;
  rental_owner uuid;
  home uuid := gen_random_uuid();
  workspace uuid;
  landlord uuid := gen_random_uuid();
  resident_email text;
  link_token text;
  payload jsonb;
  result jsonb;
  report uuid;
  ticket uuid;
  first_msg uuid;
  second_msg uuid;
BEGIN
  IF has_function_privilege('authenticated','public.agency_tenant_report_source(uuid,uuid,uuid,uuid)','execute')
    OR has_function_privilege('anon','public.agency_tenant_update_current(uuid,uuid)','execute')
    OR has_table_privilege('authenticated','private.agency_tenant_reports','select')
    THEN RAISE EXCEPTION 'Source mapping exposed'; END IF;
  FOREACH person IN ARRAY ARRAY['sponsor','staff','resident','rental_owner'] LOOP
    email_address := 'guard-' || gen_random_uuid()::text || '@example.invalid';
    actor := public.issue_registration_admission(email_address,'fixture');
    INSERT INTO auth.users(id,email,email_confirmed_at,role,aud,raw_app_meta_data,raw_user_meta_data)
      VALUES(actor,email_address,now(),'authenticated','authenticated',
        '{"provider":"email","providers":["email"]}','{"role":"homeowner"}');
    INSERT INTO public.profiles(id,email,role) VALUES(actor,email_address,'homeowner')
      ON CONFLICT (id) DO NOTHING;
    IF person='resident' THEN resident_email := email_address; END IF;
    PERFORM set_config('qa.' || person,actor::text,true);
  END LOOP;
  sponsor := current_setting('qa.sponsor')::uuid;
  staff := current_setting('qa.staff')::uuid;
  resident := current_setting('qa.resident')::uuid;
  rental_owner := current_setting('qa.rental_owner')::uuid;

  INSERT INTO public.properties(id,owner_id,property_name,address,property_type)
    VALUES(home,sponsor,'Home','Synthetic 1','rental');
  INSERT INTO public.homeowner_subscriptions(id,homeowner_id,plan_type,status,current_period_end)
    VALUES(gen_random_uuid(),sponsor,'agency','trial',now()+interval '30 days');
  workspace := public.setup_portfolio_workspace(sponsor,home,NULL,'Synthetic agency');
  INSERT INTO public.organization_memberships(org_id,user_id,org_role,status)
    VALUES(workspace,staff,'manager','active'),(workspace,resident,'tenant','active');
  INSERT INTO public.agency_landlords(id,org_id,display_name) VALUES(landlord,workspace,'Synthetic landlord');
  INSERT INTO public.agency_landlord_property_allocations(org_id,landlord_id,property_id) VALUES(workspace,landlord,home);
  INSERT INTO public.agency_landlord_identities(landlord_id,user_id) VALUES(landlord,rental_owner);
  INSERT INTO public.property_tenants(property_id,name,email,user_id,invitation_accepted_at)
    VALUES(home,'Secret name',resident_email,resident,now());
  INSERT INTO public.anonymous_report_tokens(owner_id,property_id) VALUES(sponsor,home) RETURNING token INTO link_token;
  payload := jsonb_build_object('reporter_name','Secret name','reporter_email',resident_email,
    'reporter_unit','Secret unit','reporter_phone','Secret phone','category','plumbing',
    'description','Secret description','photos',jsonb_build_array('Secret photo'),'urgency','emergency');
  result := public.submit_tenant_report_once(link_token,repeat('a',64),repeat('b',64),repeat('c',64),payload);
  report := (result->>'id')::uuid;
  result := public.submit_tenant_report_once(link_token,repeat('a',64),repeat('b',64),repeat('c',64),payload);
  SELECT ticket_id INTO ticket FROM private.agency_tenant_reports WHERE report_id = report;
  IF ticket IS NULL OR (result->>'id')::uuid IS DISTINCT FROM report OR (result->>'created')::boolean
    OR (SELECT count(*) FROM public.maintenance_tickets WHERE property_id=home) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.maintenance_tickets t WHERE t.id=ticket AND t.status='open'
      AND t.assigned_to IS NULL AND t.reported_by=sponsor AND t.priority='urgent'
      AND to_jsonb(t)::text NOT ILIKE '%secret%' AND to_jsonb(t)::text NOT LIKE '%@%')
    THEN RAISE EXCEPTION 'Expected one safe urgent ticket'; END IF;
  IF public.agency_tenant_report_source(sponsor,ticket,workspace,home) IS DISTINCT FROM report
    OR public.agency_tenant_report_source(staff,ticket,workspace,home) IS NOT NULL
    OR public.agency_tenant_report_source(resident,ticket,workspace,home) IS NOT NULL
    OR public.agency_tenant_report_source(sponsor,ticket,workspace,gen_random_uuid()) IS NOT NULL
    THEN RAISE EXCEPTION 'Invalid source access'; END IF;
  INSERT INTO public.property_team_members(property_id,invited_by,email,role,status,user_id)
    SELECT home,sponsor,email,'manager','accepted',staff FROM auth.users WHERE id=staff;
  IF public.agency_tenant_report_source(staff,ticket,workspace,home) IS DISTINCT FROM report
    OR public.report_conversation(report,staff,NULL)->>'role' IS DISTINCT FROM 'manager'
    THEN RAISE EXCEPTION 'Accepted manager denied'; END IF;
  UPDATE public.maintenance_tickets SET assigned_to=staff,status=status WHERE id=ticket;
  IF EXISTS (SELECT 1 FROM public.report_messages WHERE report_id=report)
    THEN RAISE EXCEPTION 'Assignment notified residents'; END IF;

  INSERT INTO public.report_email_access(report_id,email) VALUES(report,resident_email);
  UPDATE public.maintenance_tickets SET status='triaged' WHERE id=ticket;
  SELECT latest_message INTO first_msg FROM private.agency_tenant_reports WHERE report_id=report;
  IF first_msg IS NULL OR NOT public.agency_tenant_update_current(first_msg,rental_owner)
    OR public.agency_tenant_update_current(first_msg,resident)
    OR (SELECT count(*) FROM public.notification_queue WHERE metadata->>'_agency_report_update'=first_msg::text) <> 1
    THEN RAISE EXCEPTION 'Unverified tenant, or missing landlord update'; END IF;
  UPDATE public.report_email_access SET verified_at=now() WHERE report_id=report;
  UPDATE public.maintenance_tickets SET status='in_progress' WHERE id=ticket;
  UPDATE public.maintenance_tickets SET status='in_progress' WHERE id=ticket;
  SELECT latest_message INTO second_msg FROM private.agency_tenant_reports WHERE report_id=report;
  IF second_msg IS NULL OR public.agency_tenant_update_current(first_msg,rental_owner)
    OR NOT public.agency_tenant_update_current(second_msg,rental_owner)
    OR NOT public.agency_tenant_update_current(second_msg,resident)
    OR (SELECT count(*) FROM public.notification_queue q WHERE q.metadata->>'_agency_report_update'=second_msg::text
      AND q.metadata->>'_in_app_only'='true' AND q.action_url IS NULL AND q.user_id IN (rental_owner,resident)
      AND to_jsonb(q)::text NOT ILIKE '%secret%' AND to_jsonb(q)::text NOT LIKE '%@%') <> 2
    OR (SELECT count(*) FROM public.report_messages WHERE report_id=report AND in_app_only) <> 2
    OR EXISTS (SELECT 1 FROM public.report_email_outbox WHERE report_id=report)
    OR NOT EXISTS (SELECT 1 FROM public.emergency_report_incidents WHERE report_id=report
      AND acknowledged_at IS NULL AND closed_at IS NULL)
    THEN RAISE EXCEPTION 'Unexpected progress disclosure, duplicate or emergency acknowledgment'; END IF;
  UPDATE public.agency_landlord_identities SET approval_context=gen_random_uuid() WHERE landlord_id=landlord;
  UPDATE public.property_tenants SET is_active=false WHERE property_id=home;
  IF public.agency_tenant_update_current(second_msg,rental_owner)
    OR public.agency_tenant_update_current(second_msg,resident)
    THEN RAISE EXCEPTION 'Revoked relationship still eligible'; END IF;
  UPDATE public.homeowner_subscriptions SET status='past_due' WHERE homeowner_id=sponsor;
  IF public.agency_tenant_report_source(staff,ticket,workspace,home) IS NOT NULL
    OR public.report_conversation(report,NULL,repeat('b',64))->>'role' IS DISTINCT FROM 'resident'
    THEN RAISE EXCEPTION 'Incorrect access after plan lapse'; END IF;
  BEGIN
    PERFORM public.report_conversation(report,staff,NULL);
    RAISE EXCEPTION 'Stale manager accessed report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.maintenance_tickets SET status='closed' WHERE id=ticket;
  result := public.submit_tenant_report_once(link_token,repeat('d',64),repeat('e',64),repeat('f',64),payload);
  IF (result->>'created')::boolean IS DISTINCT FROM true
    OR (SELECT count(*) FROM public.maintenance_tickets WHERE property_id=home) <> 1
    OR (SELECT count(*) FROM public.report_messages WHERE report_id=report) <> 2
    THEN RAISE EXCEPTION 'Lapsed plan blocked safety intake or allowed routing'; END IF;
END $$;
SELECT true AS tenant_update_checks_passed;
ROLLBACK;
