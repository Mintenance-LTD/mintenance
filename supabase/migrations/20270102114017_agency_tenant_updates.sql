BEGIN;

-- No tenant names, contact details, receipt secrets or photos in portfolio data.
-- Preserve the identity and allocation at intake: a different landlord must not
-- inherit an existing conversation when the property is reallocated.
CREATE TABLE IF NOT EXISTS private.agency_tenant_reports (
  report_id uuid PRIMARY KEY REFERENCES public.anonymous_reports(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL UNIQUE REFERENCES public.maintenance_tickets(id) ON DELETE CASCADE,
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  token_id uuid NOT NULL,
  landlord_id uuid,
  landlord_user_id uuid,
  identity_context uuid,
  property_context uuid,
  latest_message uuid UNIQUE REFERENCES public.report_messages(id) ON DELETE SET NULL
);
ALTER TABLE private.agency_tenant_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.agency_tenant_reports FROM PUBLIC, anon, authenticated, service_role;

-- The shared inbox is an additional destination; the normal report, receipt
-- and emergency ownership workflow remain authoritative.
CREATE OR REPLACE FUNCTION private.agency_report_scope(p_report uuid)
RETURNS TABLE(org_id uuid, property_id uuid, owner_id uuid, token_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT p.org_id, p.id, p.owner_id, link.id
  FROM public.anonymous_reports r
  JOIN public.properties p ON p.id = r.property_id
  JOIN public.anonymous_report_tokens link ON link.id = r.token_id
    AND link.owner_id = p.owner_id AND link.property_id = p.id AND link.is_active
  JOIN public.organizations o ON o.id = p.org_id AND o.created_by = p.owner_id
  JOIN public.organization_memberships m ON m.org_id = o.id AND m.user_id = o.created_by
  WHERE r.id = p_report AND o.organization_type IN ('agency','property_management','portfolio')
    AND m.status = 'active' AND m.org_role = 'owner'
    AND private.property_owner_plan(p.owner_id) = 'agency'
    AND agency_private.confirmed_user(p.owner_id,NULL,'homeowner') = p.owner_id
$$;
REVOKE ALL ON FUNCTION private.agency_report_scope(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.route_agency_tenant_report()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  scope record;
  linked record;
  category_name text;
  urgency_name text;
  ticket uuid;
BEGIN
  SELECT * INTO scope FROM private.agency_report_scope(NEW.report_id) WHERE token_id = NEW.token_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  -- submit_tenant_report_once inserts a submission only on first success.
  -- Serialize on the report as well so a replay cannot leave an orphan ticket.
  SELECT r.category, r.urgency INTO category_name, urgency_name FROM public.anonymous_reports r
    WHERE r.id = NEW.report_id AND r.status = 'new' AND r.conversation_key_hash IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM private.agency_tenant_reports WHERE report_id = NEW.report_id)
    THEN RETURN NEW; END IF;
  IF category_name NOT IN ('plumbing','electrical','heating','structural','damp_mould','pest_control',
      'appliance','door_window','roof_guttering','garden_exterior','fire_safety','general')
    THEN category_name := 'general'; END IF;

  SELECT a.landlord_id, i.user_id, a.approval_context AS property_context, i.approval_context AS identity_context
    INTO linked FROM public.agency_landlord_property_allocations a
    JOIN public.agency_landlords l ON l.id = a.landlord_id AND l.org_id = a.org_id
    JOIN public.agency_landlord_identities i ON i.landlord_id = l.id
    WHERE a.org_id = scope.org_id AND a.property_id = scope.property_id
      AND agency_private.confirmed_user(i.user_id,NULL,'homeowner') = i.user_id
      AND NOT EXISTS (SELECT 1 FROM public.organization_memberships m WHERE m.org_id = a.org_id
        AND m.user_id = i.user_id AND m.status = 'active'
        AND m.org_role IN ('owner','manager','maintenance_coordinator'));

  -- The owner is the accountable inbox contact. Never guess a resident account.
  INSERT INTO public.maintenance_tickets(org_id,property_id,reported_by,title,description,category,priority,status)
    VALUES(scope.org_id,scope.property_id,scope.owner_id,
      'Tenant report: ' || initcap(replace(category_name,'_',' ')),
      'A tenant reported a repair. The property owner can review the private report for details.',
      category_name,CASE urgency_name WHEN 'emergency' THEN 'urgent' ELSE urgency_name END,'open')
    RETURNING id INTO ticket;
  INSERT INTO private.agency_tenant_reports(report_id,ticket_id,org_id,property_id,owner_id,token_id,
    landlord_id,landlord_user_id,identity_context,property_context)
    VALUES(NEW.report_id,ticket,scope.org_id,scope.property_id,scope.owner_id,scope.token_id,
      linked.landlord_id,linked.user_id,linked.identity_context,linked.property_context);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Roll back both secondary inserts, never a resident's safety report.
  RAISE WARNING 'Agency tenant routing failed (%)', SQLSTATE;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.route_agency_tenant_report() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS route_agency_tenant_report ON public.tenant_report_submissions;
CREATE TRIGGER route_agency_tenant_report AFTER INSERT ON public.tenant_report_submissions
  FOR EACH ROW WHEN (NEW.report_id IS NOT NULL) EXECUTE FUNCTION private.route_agency_tenant_report();

-- Automated progress is in-app only, including for opted-in email recipients.
ALTER TABLE public.report_messages ADD COLUMN IF NOT EXISTS in_app_only boolean NOT NULL DEFAULT false;
DROP TRIGGER IF EXISTS report_reply_email ON public.report_messages;
CREATE TRIGGER report_reply_email AFTER INSERT ON public.report_messages
  FOR EACH ROW WHEN (NOT NEW.in_app_only) EXECUTE FUNCTION public.queue_report_email();

-- Anonymous residents always use their receipt. Only a verified report email
-- and a pre-existing, currently accepted tenancy can also receive an inbox alert.
CREATE OR REPLACE FUNCTION private.agency_report_recipients(p_message uuid)
RETURNS TABLE(user_id uuid) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH current_report AS (
    SELECT link.*, r.created_at, r.reporter_email
    FROM private.agency_tenant_reports link
    JOIN public.report_messages msg ON msg.id = link.latest_message AND msg.report_id = link.report_id
      AND msg.author_role = 'system' AND msg.in_app_only
    JOIN public.maintenance_tickets t ON t.id = link.ticket_id AND t.org_id = link.org_id
      AND t.property_id = link.property_id AND t.reported_by = link.owner_id
    JOIN public.anonymous_reports r ON r.id = link.report_id
    JOIN LATERAL private.agency_report_scope(link.report_id) s ON s.org_id = link.org_id
      AND s.property_id = link.property_id AND s.owner_id = link.owner_id AND s.token_id = link.token_id
    WHERE link.latest_message = p_message AND r.status IN ('new','acknowledged')
  )
  SELECT i.user_id FROM current_report c
  JOIN public.agency_landlord_property_allocations a ON a.org_id = c.org_id AND a.property_id = c.property_id
    AND a.landlord_id = c.landlord_id AND a.approval_context = c.property_context
  JOIN public.agency_landlords l ON l.id = a.landlord_id AND l.org_id = a.org_id
  JOIN public.agency_landlord_identities i ON i.landlord_id = l.id AND i.user_id = c.landlord_user_id
    AND i.approval_context = c.identity_context
  WHERE agency_private.confirmed_user(i.user_id,NULL,'homeowner') = i.user_id
    AND NOT EXISTS (SELECT 1 FROM public.organization_memberships m WHERE m.org_id = c.org_id
      AND m.user_id = i.user_id AND m.status = 'active'
      AND m.org_role IN ('owner','manager','maintenance_coordinator'))
  UNION
  SELECT t.user_id FROM current_report c
  JOIN public.report_email_access a ON a.report_id = c.report_id AND a.verified_at IS NOT NULL AND a.enabled
    AND lower(btrim(a.email)) = lower(btrim(c.reporter_email))
  JOIN public.property_tenants t ON t.property_id = c.property_id AND t.is_active
    AND t.invitation_accepted_at <= c.created_at AND t.created_at <= c.created_at
    AND lower(btrim(t.email)) = lower(btrim(a.email))
    AND (t.lease_start IS NULL OR t.lease_start <= current_date)
    AND (t.lease_end IS NULL OR t.lease_end >= current_date)
  WHERE agency_private.confirmed_user(NULL,a.email,'homeowner') = t.user_id
$$;
REVOKE ALL ON FUNCTION private.agency_report_recipients(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.agency_tenant_update_current(p_message uuid, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM private.agency_report_recipients(p_message) WHERE user_id = p_user)
$$;
REVOKE ALL ON FUNCTION public.agency_tenant_update_current(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_tenant_update_current(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION private.agency_ticket_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  report uuid;
  msg uuid := gen_random_uuid();
  progress text;
BEGIN
  SELECT link.report_id INTO report
    FROM private.agency_tenant_reports link
    JOIN public.anonymous_reports r ON r.id = link.report_id AND r.status IN ('new','acknowledged')
    JOIN LATERAL private.agency_report_scope(link.report_id) s ON s.org_id = link.org_id
      AND s.property_id = link.property_id AND s.owner_id = link.owner_id AND s.token_id = link.token_id
    WHERE link.ticket_id = NEW.id AND link.org_id = NEW.org_id AND link.property_id = NEW.property_id
      AND link.owner_id = NEW.reported_by;
  IF NOT FOUND THEN RETURN NEW; END IF;
  progress := CASE NEW.status
    WHEN 'open' THEN 'open'
    WHEN 'triaged' THEN 'reviewed'
    WHEN 'in_progress' THEN 'in progress'
    WHEN 'blocked' THEN 'on hold'
    WHEN 'resolved' THEN 'resolved'
    WHEN 'closed' THEN 'closed' END;
  IF progress IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.report_messages(id,report_id,author_role,body,in_app_only)
    VALUES(msg,report,'system','The property team marked this repair request as ' || progress || '.',true);
  UPDATE private.agency_tenant_reports SET latest_message = msg WHERE report_id = report;

  -- Queue only the latest transition for the bell. All transitions remain in
  -- the private receipt history. No staff URL, tenant contact or note is sent.
  INSERT INTO public.notification_queue(user_id,notification_type,priority,title,message,metadata,scheduled_for)
    SELECT user_id,'tenant_report','medium','Repair request update',
      'The property team marked a repair request as ' || progress || '.',
      jsonb_build_object('_in_app_only',true,'_agency_report_update',msg), now()
    FROM private.agency_report_recipients(msg);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.agency_ticket_progress() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS agency_ticket_progress ON public.maintenance_tickets;
CREATE TRIGGER agency_ticket_progress AFTER UPDATE OF status ON public.maintenance_tickets
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION private.agency_ticket_progress();

-- Retain the existing accepted property manager/admin gate and also check
-- sponsorship. A shared ticket never upgrades ordinary workspace membership.
CREATE OR REPLACE FUNCTION private.active_report_manager(p_report uuid,p_property uuid,p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.properties p
    JOIN public.property_team_members pm ON pm.property_id = p.id AND pm.user_id = p_actor
      AND pm.status = 'accepted' AND pm.role IN ('admin','manager')
    LEFT JOIN private.agency_tenant_reports link ON link.report_id = p_report
    WHERE p.id = p_property AND private.property_owner_plan(p.owner_id) = 'agency'
      AND agency_private.confirmed_user(p_actor,NULL,'homeowner') = p_actor
      AND (link.report_id IS NULL OR EXISTS (
        SELECT 1 FROM private.agency_report_scope(p_report) s
        JOIN public.organization_memberships m ON m.org_id = s.org_id AND m.user_id = p_actor
        WHERE s.org_id = link.org_id AND s.property_id = link.property_id AND s.property_id = p.id
          AND s.owner_id = link.owner_id AND s.token_id = link.token_id
          AND m.status = 'active' AND m.org_role IN ('owner','manager','maintenance_coordinator')
      ))
  )
$$;
REVOKE ALL ON FUNCTION private.active_report_manager(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.active_report_manager(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.agency_tenant_report_source(p_actor uuid,p_ticket uuid,p_org uuid,p_property uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT link.report_id FROM private.agency_tenant_reports link
  JOIN public.maintenance_tickets t ON t.id = link.ticket_id AND t.org_id = link.org_id
    AND t.property_id = link.property_id AND t.reported_by = link.owner_id
  JOIN LATERAL private.agency_report_scope(link.report_id) s ON s.org_id = link.org_id
    AND s.property_id = link.property_id AND s.owner_id = link.owner_id AND s.token_id = link.token_id
  WHERE link.ticket_id = p_ticket AND link.org_id = p_org AND link.property_id = p_property
    AND (p_actor = link.owner_id OR private.active_report_manager(link.report_id,p_property,p_actor))
$$;
REVOKE ALL ON FUNCTION public.agency_tenant_report_source(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_tenant_report_source(uuid,uuid,uuid,uuid) TO service_role;

-- Same service-only receipt, owner and contractor paths as 20260930115354.
-- Apply the exact manager check to the underlying conversation, including POST.
CREATE OR REPLACE FUNCTION public.report_conversation(p_report uuid,p_actor uuid,p_hash text,p_message uuid DEFAULT NULL,p_body text DEFAULT NULL,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE r public.anonymous_reports%ROWTYPE; owner_key uuid; contractor_key uuid; actor_role text; previous public.report_messages%ROWTYPE; result jsonb;
BEGIN
 SELECT * INTO r FROM public.anonymous_reports WHERE id=p_report FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Report unavailable' USING ERRCODE='42501'; END IF;
 SELECT owner_id INTO owner_key FROM public.properties WHERE id=r.property_id;
 IF owner_key IS NULL THEN RAISE EXCEPTION 'Report unavailable' USING ERRCODE='42501'; END IF;
 SELECT contractor_id INTO contractor_key FROM public.jobs WHERE id=r.job_id AND property_id=r.property_id;
 IF p_actor=owner_key OR private.active_report_manager(p_report,r.property_id,p_actor) THEN actor_role='manager';
 ELSIF p_actor=contractor_key THEN actor_role='contractor';
 ELSIF p_hash IS NOT NULL AND p_hash=r.conversation_key_hash THEN actor_role='resident';
 ELSE RAISE EXCEPTION 'Report unavailable' USING ERRCODE='42501'; END IF;
 IF p_message IS NOT NULL THEN
 IF length(trim(p_body)) NOT BETWEEN 1 AND 5000 OR p_body IS NULL THEN RAISE EXCEPTION 'Invalid message' USING ERRCODE='22023'; END IF;
 INSERT INTO public.report_messages(id,report_id,author_id,author_role,body) VALUES(p_message,p_report,p_actor,actor_role,trim(p_body)) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN
 SELECT * INTO previous FROM public.report_messages WHERE id=p_message;
 IF previous.report_id IS DISTINCT FROM p_report OR previous.author_id IS DISTINCT FROM p_actor OR previous.author_role<>actor_role OR previous.body<>trim(p_body) THEN RAISE EXCEPTION 'Message retry differs' USING ERRCODE='22023'; END IF;
 ELSE
 INSERT INTO public.notification_queue(user_id,notification_type,priority,title,message,action_url,metadata,scheduled_for)
 SELECT target,'tenant_report','medium','Maintenance conversation updated','There is a new update on a maintenance report.','/maintenance/reports/'||p_report::text,jsonb_build_object('reportId',p_report),now()
 FROM (SELECT owner_key AS target UNION SELECT contractor_key) recipients WHERE target IS NOT NULL AND target IS DISTINCT FROM p_actor;
 END IF;
 END IF;
 SELECT jsonb_build_object('status',r.status,'role',actor_role,'messages',coalesce(jsonb_agg(to_jsonb(page)),'[]'::jsonb),'hasMore',(SELECT count(*) FROM public.report_messages WHERE report_id=p_report)>p_offset+25) INTO result
 FROM (SELECT id,author_role,body,created_at FROM public.report_messages WHERE report_id=p_report ORDER BY created_at,id OFFSET greatest(0,p_offset) LIMIT 25) page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.report_conversation(uuid,uuid,text,uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.report_conversation(uuid,uuid,text,uuid,text,integer) TO service_role;

COMMIT;
