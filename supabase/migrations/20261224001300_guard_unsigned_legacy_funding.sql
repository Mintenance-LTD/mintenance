-- Keep incomplete historical agreements available to support and for cancellation.
-- The normal signing and cosigning paths set both timestamps before acceptance.
CREATE FUNCTION public.guard_accepted_agreement_signatures()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.status='accepted' AND (NEW.homeowner_signed_at IS NULL OR NEW.contractor_signed_at IS NULL)
    AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'accepted'
      OR (OLD.homeowner_signed_at IS NOT NULL AND NEW.homeowner_signed_at IS NULL)
      OR (OLD.contractor_signed_at IS NOT NULL AND NEW.contractor_signed_at IS NULL)) THEN
   RAISE EXCEPTION 'Both parties must sign before agreement acceptance' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_accepted_agreement_signatures() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_accepted_agreement_signatures
 BEFORE INSERT OR UPDATE OF status,homeowner_signed_at,contractor_signed_at ON public.contracts
 FOR EACH ROW EXECUTE FUNCTION public.guard_accepted_agreement_signatures();

-- The previous transition guard handles new funding and release claims. Legacy
-- held rows have not transitioned. Pause their automatic processing in place.
-- Preserve existing holds, ledger state, provider references and review notes.
UPDATE public.escrow_transactions AS e
SET auto_release_enabled=false,
    admin_hold_status=CASE WHEN e.admin_hold_status IN ('admin_hold','held') THEN e.admin_hold_status
                           ELSE 'pending_review' END,
    release_blocked_reason=coalesce(nullif(e.release_blocked_reason,''),'Incomplete agreement signatures require review'),
    updated_at=now()
WHERE e.status IN ('held','awaiting_homeowner_approval')
 AND EXISTS (
   SELECT FROM public.contracts AS c WHERE c.job_id=e.job_id AND c.status='accepted'
    AND (c.homeowner_signed_at IS NULL OR c.contractor_signed_at IS NULL)
 );
