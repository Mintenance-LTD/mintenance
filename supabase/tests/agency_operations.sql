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
  INSERT INTO public.homeowner_subscriptions(id,homeowner_id,plan_type,status,current_period_end)
    VALUES(offer,sponsor,'agency','trial',now()+interval '30 days');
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

DO $$
DECLARE
  owner_id_ uuid := current_setting('qa.sponsor')::uuid;
  manager uuid := current_setting('qa.staff')::uuid;
  resident uuid := current_setting('qa.reporter')::uuid;
  agency uuid := current_setting('qa.workspace')::uuid;
  home uuid := current_setting('qa.home')::uuid;
  repair uuid := current_setting('qa.ticket')::uuid;
  landlord uuid := gen_random_uuid();
  july date := date '2026-07-01';
  v jsonb;
BEGIN
  IF has_function_privilege('authenticated','public.agency_operations(uuid,uuid,date,text)','execute')
    OR has_function_privilege('anon','agency_private.operations_snapshot(uuid,uuid,date,text)','execute')
    THEN RAISE EXCEPTION 'User can bypass server'; END IF;
  BEGIN
    PERFORM public.agency_operations(agency,resident,july,'certificates');
    RAISE EXCEPTION 'Resident accessed expiry list';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.agency_landlords(id,org_id,display_name) VALUES(landlord,agency,'Test landlord');
  INSERT INTO public.agency_landlord_property_allocations(org_id,landlord_id,property_id) VALUES(agency,landlord,home);
  INSERT INTO public.compliance_certificates(owner_id,property_id,cert_type,issued_date,expiry_date,status)
    VALUES(owner_id_,home,'gas_safety','2025-01-10','2026-01-10','expired');
  UPDATE public.compliance_certificates SET issued_date='2026-01-10',expiry_date='2027-01-10',status='valid' WHERE property_id=home AND cert_type='gas_safety';
  v:=public.agency_operations(agency,manager,july,'certificates');
  IF jsonb_array_length(v)<>1 OR v->0->>'expiry'<>'2027-01-10' THEN RAISE EXCEPTION 'Renewal selected incorrectly'; END IF;
  INSERT INTO public.portfolio_ticket_work_orders(ticket_id,revision,arrangement,contractor_name)
    VALUES(repair,3,'agency_contractor','Test contractor');
  INSERT INTO public.portfolio_ticket_work_order_revisions(ticket_id,revision,actor_id,recorded_at,snapshot) VALUES
    (repair,1,owner_id_,'2026-06-30 22:55+00','{"invoicedPence":10000}'),
    (repair,2,owner_id_,'2026-06-30 23:05+00','{"invoicedPence":13500,"paidPence":10000}'),
    (repair,3,owner_id_,'2026-07-02 10:00+00','{"invoicedPence":13500,"paidPence":10000,"completionNote":"secret"}');
  DELETE FROM public.agency_landlord_property_allocations WHERE org_id=agency AND property_id=home;
  v:=public.agency_operations(agency,manager,july,'spending');
  IF jsonb_array_length(v)<>1 OR (v->0->>'invoiced')::int IS DISTINCT FROM 3500 OR (v->0->>'paid')::int IS DISTINCT FROM 10000
    OR v->0->>'landlordId' IS DISTINCT FROM landlord::text OR v::text LIKE '%secret%'
    THEN RAISE EXCEPTION 'Incorrect monthly costs'; END IF;
  INSERT INTO public.agency_dispatch_state(ticket_id,org_id,property_id) VALUES(repair,agency,home);
  INSERT INTO public.agency_dispatch_quotes(ticket_id,version,amount_pence,scope) VALUES(repair,1,12300,'Test');
  INSERT INTO public.agency_dispatch_assignments(ticket_id,version,contractor_id,dispatched_at,accepted_at)
    VALUES(repair,1,resident,'2026-07-01 10:00+00','2026-07-01 10:42+00');
  v:=public.agency_operations(agency,manager,july,'contractors');
  IF (v->0->>'minutes')::int IS DISTINCT FROM 42 THEN RAISE EXCEPTION 'Bad response time'; END IF;
  UPDATE public.organization_memberships SET org_role='maintenance_coordinator' WHERE org_id=agency AND user_id=manager;
  PERFORM public.agency_operations(agency,manager,july,'certificates');
  BEGIN
    PERFORM public.agency_operations(agency,manager,july,'spending');
    RAISE EXCEPTION 'Coordinator received totals';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.homeowner_subscriptions SET status='past_due' WHERE homeowner_id=owner_id_;
  BEGIN
    PERFORM public.agency_operations(agency,owner_id_,july,'certificates');
    RAISE EXCEPTION 'Expired sponsor admitted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT true AS operations_checks_passed;
ROLLBACK;
