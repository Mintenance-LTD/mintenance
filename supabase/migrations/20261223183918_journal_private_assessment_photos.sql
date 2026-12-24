BEGIN;
ALTER TABLE public.account_deletion_cleanup_steps
  DROP CONSTRAINT account_deletion_cleanup_steps_kind_check,
  ADD CONSTRAINT account_deletion_cleanup_steps_kind_check CHECK
    (kind IN ('auth_user','stripe_subscription','assessment_photo','storage_review'));

-- The journal entry and the existing erasure eligibility checks run in the
-- same transaction. A financial, dispute or sharing hold rolls both back.
-- Read metadata only. Bytes are removed later via the Storage API.
CREATE FUNCTION public.snapshot_private_assessment_photos()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog AS $$
DECLARE prefix text := 'quick-ai/' || NEW.user_id::text || '/';
BEGIN
  IF EXISTS (SELECT 1 FROM public.messages m
    WHERE (m.sender_id = NEW.user_id OR m.receiver_id = NEW.user_id)
      AND m.sender_id IS DISTINCT FROM m.receiver_id)
    -- Deleting a profile cascades its tickets, but case messages, events,
    -- appeals and evidence must survive for review. Deleting the owner's job
    -- can also strand a case opened by a different participant.
    OR EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.user_id = NEW.user_id)
    OR EXISTS (SELECT 1 FROM public.support_tickets t JOIN public.jobs j ON j.id = t.job_id
      WHERE j.homeowner_id = NEW.user_id)
    OR EXISTS (SELECT 1 FROM public.safety_reports r
      WHERE r.author_id = NEW.user_id OR r.reporter_id = NEW.user_id)
  THEN
    RAISE EXCEPTION 'ACCOUNT_ERASURE_REQUIRES_REVIEW' USING ERRCODE = 'P0001';
  END IF;

  WITH candidates AS (
    SELECT o.id, o.name,
      (o.bucket_id = 'assessment-photos'
       AND o.name ~ ('^' || prefix || '[0-9]{13}-[0-9]{1,2}[.](jpg|png|webp|heic|heif)$')
       AND (o.owner_id IS NULL OR o.owner_id = NEW.user_id::text)) AS eligible
    FROM storage.objects o
    WHERE o.owner_id = NEW.user_id::text
      OR (o.bucket_id = 'assessment-photos' AND (
        starts_with(o.name,prefix)
        OR EXISTS (SELECT 1 FROM public.building_assessments a
          WHERE a.user_id = NEW.user_id
            AND starts_with(o.name,'assessments/' || a.id::text || '/'))
      ))
  )
  INSERT INTO public.account_deletion_cleanup_steps(operation_id,kind,resource_id,status)
  SELECT NEW.id,
    CASE WHEN eligible THEN 'assessment_photo' ELSE 'storage_review' END,
    CASE WHEN eligible THEN name ELSE id::text END,
    CASE WHEN eligible THEN 'pending' ELSE 'needs_review' END
  FROM candidates;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.snapshot_private_assessment_photos() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER capture_private_assessment_photos AFTER INSERT ON public.account_deletion_operations
  FOR EACH ROW EXECUTE FUNCTION public.snapshot_private_assessment_photos();
COMMIT;
