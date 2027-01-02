BEGIN;

-- Internal only. Match getHomeownerPlan and sync_homeowner_subscription:
-- choose the latest record *before* checking its status. A scheduled
-- cancellation does not shorten a paid period or an unexpired trial.
CREATE FUNCTION private.property_owner_plan(p_owner uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = p_owner AND role = 'homeowner' AND deleted_at IS NULL
    ) THEN 'free'
    WHEN EXISTS (
      SELECT 1 FROM public.early_access_grants WHERE user_id = p_owner
        AND grant_type = 'max_subscription_features' AND role IN ('homeowner','contractor')
    ) THEN 'agency'
    ELSE coalesce((
      SELECT CASE WHEN s.plan_type IN ('landlord','agency') AND (
        (s.status = 'active' AND s.current_period_end IS NULL)
        OR (s.status IN ('active','trial') AND s.current_period_end > statement_timestamp())
      ) THEN s.plan_type ELSE 'free' END
      FROM public.homeowner_subscriptions s WHERE s.homeowner_id = p_owner
      ORDER BY s.created_at DESC, s.id DESC LIMIT 1
    ), 'free')
  END
$$;
REVOKE ALL ON FUNCTION private.property_owner_plan(uuid) FROM PUBLIC, anon, authenticated;

-- Both the API RPC and direct property writes go through the same quota.
-- Serialize on the owner, not the new property. Updating the lock row also
-- makes stale repeatable-read writers fail rather than use an old count.
CREATE FUNCTION private.guard_property_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role text;
  v_plan text;
  v_limit integer;
  v_new_owner boolean := TG_OP = 'INSERT';
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_new_owner := NEW.owner_id IS DISTINCT FROM OLD.owner_id;
    IF NOT v_new_owner AND NEW.org_id IS NOT DISTINCT FROM OLD.org_id THEN RETURN NEW; END IF;
  END IF;

  IF v_new_owner THEN
    IF current_setting('transaction_isolation') IN ('serializable','repeatable read') THEN
      UPDATE public.profiles SET id = id
        WHERE id = NEW.owner_id AND deleted_at IS NULL RETURNING role INTO v_role;
    ELSE
      SELECT role INTO v_role FROM public.profiles
        WHERE id = NEW.owner_id AND deleted_at IS NULL FOR UPDATE;
    END IF;
    IF v_role IS NULL OR v_role NOT IN ('homeowner','admin') THEN
      RAISE EXCEPTION 'A homeowner account is required' USING ERRCODE = '42501';
    END IF;
    v_plan := private.property_owner_plan(NEW.owner_id);
    IF v_role <> 'admin' AND v_plan <> 'agency' THEN
      v_limit := CASE WHEN v_plan = 'landlord' THEN 25 ELSE 1 END;
      IF (SELECT count(*) FROM public.properties WHERE owner_id = NEW.owner_id) >= v_limit THEN
        RAISE EXCEPTION 'Property limit reached' USING ERRCODE = 'PPL01';
      END IF;
    END IF;
  END IF;

  -- Keep management of unlinked homes independent of any workspace. A
  -- direct client cannot detach a property from somebody else's workspace.
  -- ON DELETE SET NULL must continue to work after removal of the parent.
  IF TG_OP = 'UPDATE' AND OLD.org_id IS NOT NULL AND NEW.org_id IS DISTINCT FROM OLD.org_id
    AND EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = OLD.org_id AND (
      o.created_by <> OLD.owner_id OR NOT EXISTS (
        SELECT 1 FROM public.organization_memberships m WHERE m.org_id = o.id
          AND m.user_id = OLD.owner_id AND m.status = 'active' AND m.org_role = 'owner'
      )
    )) THEN
    RAISE EXCEPTION 'Workspace ownership required' USING ERRCODE = '42501';
  END IF;
  IF NEW.org_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.organizations o
    JOIN public.organization_memberships m ON m.org_id = o.id AND m.user_id = o.created_by
    WHERE o.id = NEW.org_id AND o.created_by = NEW.owner_id
      AND o.organization_type IN ('agency','portfolio','property_management')
      AND m.status = 'active' AND m.org_role = 'owner'
      AND coalesce(v_plan, private.property_owner_plan(o.created_by)) = 'agency'
  ) THEN
    RAISE EXCEPTION 'Active Agency workspace ownership required' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_property_plan() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enforce_property_plan
BEFORE INSERT OR UPDATE OF owner_id, org_id ON public.properties
FOR EACH ROW EXECUTE FUNCTION private.guard_property_plan();

-- Pending invites cannot be accepted after the sponsor loses Agency.
-- Keep declines, removals and account-deletion cleanup available.
CREATE FUNCTION private.guard_property_share()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_owner uuid;
BEGIN
  IF NEW.status = 'declined' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.user_id IS NULL AND OLD.user_id IS NOT NULL
     AND OLD.status = NEW.status AND OLD.property_id = NEW.property_id THEN RETURN NEW; END IF;
  SELECT owner_id INTO v_owner FROM public.properties WHERE id = NEW.property_id FOR UPDATE;
  IF v_owner IS NULL OR private.property_owner_plan(v_owner) <> 'agency' THEN
    RAISE EXCEPTION 'Active Agency plan required for property sharing' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'accepted' AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = NEW.user_id AND role = 'homeowner' AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Active homeowner account required' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_property_share() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enforce_property_share_plan
BEFORE INSERT OR UPDATE OF property_id, user_id, status, role, email ON public.property_team_members
FOR EACH ROW EXECUTE FUNCTION private.guard_property_share();

-- Web and mobile invite/organization mutations already use server handlers.
-- Keep existing membership SELECT permissions, including contractor-company
-- workflows. Remove both table and legacy column grants for direct writes.
DO $$
DECLARE t text; cols text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organizations','organization_invitations','organization_memberships','property_team_members','early_access_grants']
  LOOP
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
      FROM pg_catalog.pg_attribute
      WHERE attrelid = format('public.%I',t)::regclass AND attnum > 0 AND NOT attisdropped;
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('REVOKE INSERT (%s), UPDATE (%s), REFERENCES (%s) ON public.%I FROM PUBLIC, anon, authenticated',cols,cols,cols,t);
  END LOOP;
END;
$$;

-- RLS combines these restrictions with the existing permissive policies.
-- This private predicate resolves sponsor data without granting a member
-- direct access to other accounts' subscription or grant records.
CREATE FUNCTION private.workspace_staff_allowed(p_org uuid, p_property_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organizations o
    JOIN public.organization_memberships staff ON staff.org_id = o.id
    JOIN public.profiles actor ON actor.id = staff.user_id
    WHERE o.id = p_org AND actor.id = (SELECT auth.uid())
      AND actor.deleted_at IS NULL AND staff.status = 'active'
      AND (o.organization_type = 'contractor_company' OR (
        o.organization_type IN ('agency','portfolio','property_management')
        AND actor.role = 'homeowner'
        AND staff.org_role IN ('owner','manager','maintenance_coordinator')
        AND (p_property_owner IS NULL OR o.created_by = p_property_owner)
        AND EXISTS (SELECT 1 FROM public.organization_memberships sponsor
                    WHERE sponsor.org_id = o.id AND sponsor.user_id = o.created_by
                      AND sponsor.org_role = 'owner' AND sponsor.status = 'active')
        AND private.property_owner_plan(o.created_by) = 'agency'
      ))
  )
$$;
REVOKE ALL ON FUNCTION private.workspace_staff_allowed(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.workspace_staff_allowed(uuid,uuid) TO authenticated;

CREATE POLICY properties_require_current_sponsor ON public.properties AS RESTRICTIVE
FOR SELECT TO authenticated USING (
  owner_id = (SELECT auth.uid()) OR (SELECT public.is_admin(auth.uid()))
  OR (org_id IS NOT NULL AND private.workspace_staff_allowed(org_id, owner_id))
);
CREATE POLICY organizations_require_current_sponsor ON public.organizations AS RESTRICTIVE
FOR SELECT TO authenticated USING (
  organization_type = 'contractor_company' OR created_by = (SELECT auth.uid())
  OR (SELECT public.is_admin(auth.uid())) OR private.workspace_staff_allowed(id, NULL)
);

-- Only expose currently usable invitation details. Keep owner cleanup
-- available after lapse and keep contractor-company invitation rules intact.
CREATE FUNCTION private.share_metadata_allowed(p_row uuid, p_team boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL THEN RETURN false; END IF;
  IF p_team THEN
    RETURN EXISTS (
      SELECT 1 FROM public.property_team_members m
      JOIN public.properties p ON p.id = m.property_id
      WHERE m.id = p_row AND (
        p.owner_id = v_actor OR (private.property_owner_plan(p.owner_id) = 'agency' AND (
          m.user_id = v_actor OR (m.user_id IS NULL AND m.status = 'pending' AND EXISTS (
            SELECT 1 FROM auth.users u WHERE u.id = v_actor AND u.email_confirmed_at IS NOT NULL
              AND lower(u.email) = lower(m.email)
          ))
        ))
      )
    );
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.organization_invitations i JOIN public.organizations o ON o.id = i.org_id
    WHERE i.id = p_row AND (o.organization_type = 'contractor_company' OR o.created_by = v_actor
      OR private.workspace_staff_allowed(o.id,NULL)
      OR (i.accepted_at IS NULL AND i.revoked_at IS NULL AND EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = v_actor AND u.email_confirmed_at IS NOT NULL
          AND lower(u.email) = lower(i.invited_email)
      ) AND private.property_owner_plan(o.created_by) = 'agency' AND EXISTS (
        SELECT 1 FROM public.organization_memberships m WHERE m.org_id = o.id
          AND m.user_id = o.created_by AND m.status = 'active' AND m.org_role = 'owner'
      ))
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION private.share_metadata_allowed(uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.share_metadata_allowed(uuid,boolean) TO authenticated;
CREATE POLICY property_shares_require_current_sponsor ON public.property_team_members AS RESTRICTIVE
FOR SELECT TO authenticated USING (
  (SELECT public.is_admin(auth.uid())) OR private.share_metadata_allowed(id, true)
);
CREATE POLICY org_invites_require_current_sponsor ON public.organization_invitations AS RESTRICTIVE
FOR SELECT TO authenticated USING (
  (SELECT public.is_admin(auth.uid())) OR private.share_metadata_allowed(id, false)
);

-- Scope ticket history to the correct property and organization. A reporter
-- still sees their own safety report and tenant-visible updates after lapse.
-- A staff reporter must not inherit access to internal notes via that path.
CREATE POLICY tickets_require_current_sponsor ON public.maintenance_tickets AS RESTRICTIVE
FOR SELECT TO authenticated USING (
  reported_by = (SELECT auth.uid()) OR (SELECT public.is_admin(auth.uid()))
  OR EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id = maintenance_tickets.property_id AND p.org_id = maintenance_tickets.org_id
      AND (p.owner_id = (SELECT auth.uid()) OR private.workspace_staff_allowed(p.org_id,p.owner_id))
  )
);
CREATE POLICY ticket_updates_require_current_sponsor ON public.ticket_updates AS RESTRICTIVE
FOR SELECT TO authenticated USING (
  (SELECT public.is_admin(auth.uid())) OR EXISTS (
    SELECT 1 FROM public.maintenance_tickets t
    WHERE t.id = ticket_updates.ticket_id AND (
      (t.reported_by = (SELECT auth.uid()) AND ticket_updates.visibility = 'tenant_visible')
      OR EXISTS (
        SELECT 1 FROM public.properties p
        WHERE p.id = t.property_id AND p.org_id = t.org_id
          AND (p.owner_id = (SELECT auth.uid()) OR private.workspace_staff_allowed(p.org_id,p.owner_id))
      )
    )
  )
);

COMMIT;
