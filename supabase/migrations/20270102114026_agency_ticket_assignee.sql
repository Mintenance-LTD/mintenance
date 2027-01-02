BEGIN;

-- The existing RPC is invoker-only. Its service-role caller needs the same
-- sponsor check used by property access, including founder and trial grants.
GRANT EXECUTE ON FUNCTION private.property_owner_plan(uuid) TO service_role;

-- One transaction for a ticket transition and its communication record.
-- Only the authenticated API may supply the verified actor identity.
CREATE OR REPLACE FUNCTION public.update_portfolio_ticket(
  p_ticket_id uuid, p_actor_id uuid, p_changes jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_ticket public.maintenance_tickets%ROWTYPE;
  v_role text;
  v_manager boolean;
  v_note text := nullif(btrim(p_changes->>'resolutionNote'), '');
  v_body text;
  v_assignee uuid;
  v_assignee_label text;
BEGIN
  SELECT * INTO v_ticket FROM public.maintenance_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002'; END IF;
  SELECT org_role INTO v_role FROM public.organization_memberships
    WHERE org_id = v_ticket.org_id AND user_id = p_actor_id AND status = 'active';
  v_manager := coalesce(v_role IN ('owner','manager','maintenance_coordinator'), false)
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = p_actor_id AND role = 'admin');
  IF NOT v_manager AND v_ticket.reported_by IS DISTINCT FROM p_actor_id THEN
    RAISE EXCEPTION 'Ticket access denied' USING ERRCODE = '42501';
  END IF;
  IF p_changes ?| ARRAY['status','priority','assignedTo'] AND NOT v_manager THEN
    RAISE EXCEPTION 'Only managers can change ticket fields' USING ERRCODE = '42501';
  END IF;
  IF p_changes ? 'assignedTo' THEN
    -- Lock the actual property, sponsor, actor and target rows during the
    -- handoff. A tenant, suspended employee or admin outside the workspace
    -- cannot assign work, including clearing a previous assignment.
    PERFORM 1
      FROM public.organizations o
      JOIN public.properties p ON p.org_id = o.id AND p.owner_id = o.created_by
      JOIN public.organization_memberships sponsor ON sponsor.org_id = o.id AND sponsor.user_id = o.created_by
      JOIN public.organization_memberships actor ON actor.org_id = o.id AND actor.user_id = p_actor_id
      JOIN public.profiles a ON a.id = actor.user_id
      WHERE o.id = v_ticket.org_id AND p.id = v_ticket.property_id
        AND o.organization_type IN ('agency','portfolio','property_management')
        AND sponsor.org_role = 'owner' AND sponsor.status = 'active'
        AND private.property_owner_plan(o.created_by) = 'agency'
        AND actor.org_role IN ('owner','manager','maintenance_coordinator') AND actor.status = 'active'
        AND a.role = 'homeowner' AND a.deleted_at IS NULL
      FOR SHARE OF o, p, sponsor, actor, a;
    IF NOT FOUND THEN RAISE EXCEPTION 'Workspace access required' USING ERRCODE = '42501'; END IF;

    IF p_changes ? 'expectedAssignedTo'
       AND (p_changes->>'expectedAssignedTo')::uuid IS DISTINCT FROM v_ticket.assigned_to THEN
      RAISE EXCEPTION 'Ticket assignment changed' USING ERRCODE = '40001';
    END IF;
    v_assignee := (p_changes->>'assignedTo')::uuid;
    IF v_assignee IS NOT NULL THEN
      SELECT coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), 'Team member')
        INTO v_assignee_label FROM public.organization_memberships m
        JOIN public.profiles u ON u.id = m.user_id
        WHERE m.org_id = v_ticket.org_id AND m.user_id = v_assignee
          AND m.status = 'active' AND m.org_role IN ('owner','manager','maintenance_coordinator')
          AND u.role = 'homeowner' AND u.deleted_at IS NULL
        FOR SHARE OF m, u;
      IF NOT FOUND THEN RAISE EXCEPTION 'Assignee must be active workspace staff' USING ERRCODE = '22023'; END IF;
    END IF;
  END IF;
  IF length(coalesce(v_note,'')) > 5000 THEN
    RAISE EXCEPTION 'Note too long' USING ERRCODE = '22023';
  END IF;
  v_body := concat_ws(E'\n',
    CASE WHEN p_changes ? 'status' THEN format('Status: %s → %s', v_ticket.status, p_changes->>'status') END,
    CASE WHEN p_changes ? 'priority' THEN format('Priority: %s → %s', v_ticket.priority, p_changes->>'priority') END,
    CASE WHEN p_changes ? 'assignedTo' THEN
      CASE WHEN v_assignee IS NULL THEN 'Assignment cleared' ELSE 'Assigned to ' || v_assignee_label END
    END,
    v_note);
  IF v_body = '' THEN RAISE EXCEPTION 'No ticket changes provided' USING ERRCODE = '22023'; END IF;
  UPDATE public.maintenance_tickets SET
    status = CASE WHEN p_changes ? 'status' THEN p_changes->>'status' ELSE status END,
    priority = CASE WHEN p_changes ? 'priority' THEN p_changes->>'priority' ELSE priority END,
    assigned_to = CASE WHEN p_changes ? 'assignedTo' THEN v_assignee ELSE assigned_to END,
    resolved_at = CASE WHEN NOT p_changes ? 'status' THEN resolved_at
      WHEN p_changes->>'status' IN ('resolved','closed') THEN coalesce(resolved_at,now()) ELSE NULL END,
    updated_at = now()
  WHERE id = p_ticket_id RETURNING * INTO v_ticket;
  INSERT INTO public.ticket_updates(ticket_id,author_id,update_type,body,visibility)
    VALUES (p_ticket_id,p_actor_id,
      CASE WHEN p_changes ? 'status' THEN 'status_change' WHEN p_changes ? 'assignedTo' THEN 'assignment' ELSE 'comment' END,
      v_body, CASE WHEN v_manager THEN 'internal' ELSE 'tenant_visible' END);
  RETURN to_jsonb(v_ticket);
END;
$$;
REVOKE ALL ON FUNCTION public.update_portfolio_ticket(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_portfolio_ticket(uuid,uuid,jsonb) TO service_role;

COMMIT;
