BEGIN;

-- Existing document settings remain private unless an owner opts in.
ALTER TABLE public.organization_document_branding
  ADD COLUMN tenant_portal_enabled boolean NOT NULL DEFAULT false;

-- Capture the landlord at the time of each change. Never apply today's
-- allocation to historic costs (including revisions before this migration).
ALTER TABLE public.portfolio_ticket_work_order_revisions
  ADD COLUMN statement_landlord_id uuid,
  ADD COLUMN statement_property_id uuid,
  ADD COLUMN statement_org_id uuid;

CREATE FUNCTION agency_private.record_work_order_context()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  SELECT t.org_id,t.property_id,a.landlord_id
    INTO NEW.statement_org_id,NEW.statement_property_id,NEW.statement_landlord_id
  FROM public.maintenance_tickets t
  JOIN public.properties p ON p.id=t.property_id AND p.org_id=t.org_id
  LEFT JOIN public.agency_landlord_property_allocations a
    ON a.org_id=t.org_id AND a.property_id=t.property_id
  WHERE t.id=NEW.ticket_id;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION agency_private.record_work_order_context() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION agency_private.record_work_order_context() TO service_role;
CREATE TRIGGER capture_agency_cost_context
  BEFORE INSERT ON public.portfolio_ticket_work_order_revisions
  FOR EACH ROW EXECUTE FUNCTION agency_private.record_work_order_context();

-- Revisions are insert-only for the service role. Project only the required
-- amounts, excluding payment references, completion notes and actor data.
CREATE FUNCTION agency_private.operations_snapshot(p_org uuid,p_actor uuid,p_month date,p_section text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  sponsor uuid;
  member_role text;
  period_start timestamptz := p_month::timestamp AT TIME ZONE 'Europe/London';
  period_end timestamptz := (p_month+interval '1 month') AT TIME ZONE 'Europe/London';
  result jsonb;
BEGIN
  SELECT o.created_by,m.org_role INTO sponsor,member_role
  FROM public.organizations o
  JOIN public.organization_memberships m ON m.org_id=o.id AND m.user_id=p_actor AND m.status='active'
  JOIN public.organization_memberships b ON b.org_id=o.id AND b.user_id=o.created_by
    AND b.org_role='owner' AND b.status='active'
  JOIN public.profiles u ON u.id=p_actor AND u.role='homeowner' AND u.deleted_at IS NULL
  WHERE o.id=p_org AND o.organization_type IN ('agency','property_management','portfolio')
    AND m.org_role IN ('manager','owner','maintenance_coordinator')
    AND private.property_owner_plan(o.created_by)='agency';
  IF sponsor IS NULL OR (member_role='maintenance_coordinator' AND p_section IS DISTINCT FROM 'certificates')
  THEN RAISE EXCEPTION 'Agency access required' USING ERRCODE='42501'; END IF;
  IF p_section='certificates' THEN
    WITH homes AS (
      SELECT p.id,coalesce(nullif(p.property_name,''),p.address,'Unnamed property') AS label
      FROM public.properties p WHERE p.org_id=p_org AND p.owner_id=sponsor
    ), latest AS (
      SELECT DISTINCT ON (c.property_id,c.property_room_id,c.cert_type)
        c.property_id,c.cert_type,c.expiry_date,c.status,c.property_room_id
      FROM public.compliance_certificates c JOIN homes h ON h.id=c.property_id
      WHERE c.owner_id=sponsor
      ORDER BY c.property_id,c.property_room_id,c.cert_type,c.issued_date DESC NULLS LAST,
        c.created_at DESC,c.id DESC
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'propertyId',h.id,'property',h.label,'kind',c.cert_type,
      'room',r.name,'expiry',CASE WHEN c.status='missing' THEN NULL ELSE c.expiry_date END
    ) ORDER BY c.expiry_date,h.label,c.cert_type),'[]'::jsonb) INTO result
    FROM homes h LEFT JOIN latest c ON c.property_id=h.id
    LEFT JOIN public.property_rooms r ON r.id=c.property_room_id AND r.property_id=h.id;
  ELSIF p_month IS NULL OR extract(day FROM p_month)<>1 THEN
    RAISE EXCEPTION 'Choose a calendar month' USING ERRCODE='22023';
  ELSIF p_section='contractors' THEN
    WITH assignments AS (
      SELECT a.contractor_id,
        coalesce(nullif(btrim(c.company_name),''),nullif(btrim(concat_ws(' ',c.first_name,c.last_name)),''),'Contractor') AS contractor,
        a.accepted_at,a.dispatched_at,t.status,t.resolved_at
      FROM public.agency_dispatch_assignments a
      JOIN public.maintenance_tickets t ON t.id=a.ticket_id AND t.org_id=p_org
      JOIN public.properties p ON p.id=t.property_id AND p.org_id=p_org AND p.owner_id=sponsor
      LEFT JOIN public.profiles c ON c.id=a.contractor_id AND c.deleted_at IS NULL
      WHERE a.dispatched_at>=period_start AND a.dispatched_at<period_end AND a.revoked_at IS NULL
    ), counts AS (
      SELECT contractor_id,contractor,count(*) AS sent,count(accepted_at) AS accepted,
        count(*) FILTER(WHERE accepted_at IS NOT NULL AND status IN ('resolved','closed')) AS completed,
        round(avg(extract(epoch FROM (accepted_at-dispatched_at))/60) FILTER (WHERE accepted_at>=dispatched_at)) AS minutes
      FROM assignments GROUP BY contractor_id,contractor
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('name',contractor,'sent',sent,'accepted',accepted,
      'completed',completed,'minutes',minutes) ORDER BY sent DESC,contractor,contractor_id),'[]'::jsonb) INTO result FROM counts;
  ELSIF p_section='spending' THEN
    WITH movements AS (
      SELECT r.ticket_id,t.property_id,coalesce(nullif(p.property_name,''),p.address,'Unnamed property') AS label,
        l.id AS landlord_id,l.display_name AS landlord,
        coalesce((r.snapshot->>'invoicedPence')::bigint,0)-coalesce((prev.snapshot->>'invoicedPence')::bigint,0) AS invoice,
        coalesce((r.snapshot->>'paidPence')::bigint,0)-coalesce((prev.snapshot->>'paidPence')::bigint,0) AS paid
      FROM public.portfolio_ticket_work_order_revisions r
      JOIN public.maintenance_tickets t ON t.id=r.ticket_id AND t.org_id=p_org
      JOIN public.properties p ON p.id=t.property_id AND p.org_id=p_org AND p.owner_id=sponsor
      LEFT JOIN public.portfolio_ticket_work_order_revisions prev
        ON prev.ticket_id=r.ticket_id AND prev.revision=r.revision-1
      LEFT JOIN public.agency_landlords l ON l.org_id=p_org AND l.id=r.statement_landlord_id
        AND r.statement_org_id=p_org AND r.statement_property_id=t.property_id
      WHERE r.recorded_at>=period_start AND r.recorded_at<period_end
        AND (r.statement_org_id IS NULL OR r.statement_org_id=p_org)
    ), items AS (
      SELECT property_id,label,landlord_id,landlord,
        count(DISTINCT ticket_id) AS repairs,sum(invoice) AS invoiced,sum(paid) AS paid
      FROM movements WHERE invoice<>0 OR paid<>0
      GROUP BY property_id,label,landlord_id,landlord
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('propertyId',property_id,'property',label,
      'landlordId',landlord_id,'landlord',landlord,'repairs',repairs,'invoiced',invoiced,'paid',paid)
      ORDER BY invoiced DESC,label,property_id),'[]'::jsonb) INTO result FROM items;
  ELSE
    RAISE EXCEPTION 'Unknown agency report' USING ERRCODE='22023';
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION agency_private.operations_snapshot(uuid,uuid,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION agency_private.operations_snapshot(uuid,uuid,date,text) TO service_role;

CREATE FUNCTION public.agency_operations(p_org uuid,p_actor uuid,p_month date,p_section text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT agency_private.operations_snapshot(p_org,p_actor,p_month,p_section)
$$;
REVOKE ALL ON FUNCTION public.agency_operations(uuid,uuid,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.agency_operations(uuid,uuid,date,text) TO service_role;
COMMIT;
