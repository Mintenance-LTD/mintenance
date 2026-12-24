-- Job and review safety. No direct access to the block graph, reporter
-- identities or retained content. API routes pass the authenticated actor.
CREATE TABLE public.contact_blocks(
 blocker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 blocked_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(blocker_id,blocked_id),CHECK(blocker_id<>blocked_id)
);
CREATE INDEX contact_blocks_reverse ON public.contact_blocks(blocked_id,blocker_id);
CREATE TABLE public.safety_reports(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reporter_id uuid NOT NULL, author_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('message','review','reply')),
 subject_id uuid NOT NULL,reason text NOT NULL,
 evidence jsonb NOT NULL,
 ticket_id uuid UNIQUE NOT NULL REFERENCES public.support_tickets(id),
 decision text CHECK(decision IN ('removed','retained')),
 decided_by uuid,decided_at timestamptz,
 appeal_ticket_id uuid UNIQUE REFERENCES public.support_tickets(id),
 appeal_decision text CHECK(appeal_decision IN ('upheld','reversed')),
 appeal_decided_by uuid,appeal_decided_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(author_id<>reporter_id)
);
CREATE UNIQUE INDEX safety_one_open_report ON public.safety_reports(reporter_id,kind,subject_id) WHERE decision IS NULL;
CREATE INDEX safety_reporter_history ON public.safety_reports(reporter_id,created_at DESC);
CREATE INDEX safety_author_history ON public.safety_reports(author_id,created_at DESC);
CREATE INDEX safety_subject ON public.safety_reports(kind,subject_id);
ALTER TABLE public.contact_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safety_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_blocks,public.safety_reports FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.contact_blocks,public.safety_reports TO service_role;

CREATE FUNCTION public.contact_blocked(p_actor uuid,p_peer uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.contact_blocks
 WHERE (blocker_id=p_actor AND blocked_id=p_peer) OR (blocker_id=p_peer AND blocked_id=p_actor))
$$;

CREATE FUNCTION public.set_contact_block(p_actor uuid,p_peer uuid,p_job uuid,p_block boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE j public.jobs; ticket uuid;
BEGIN
 IF p_actor IS NULL OR p_peer IS NULL OR p_peer=p_actor OR p_block IS NULL THEN
  RAISE EXCEPTION 'Invalid participant' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(least(p_actor,p_peer)::text||greatest(p_actor,p_peer)::text,0));
 IF NOT p_block THEN
  DELETE FROM public.contact_blocks WHERE blocker_id=p_actor AND blocked_id=p_peer;
  RETURN NULL;
 END IF;
 SELECT * INTO j FROM public.jobs WHERE id=p_job;
 IF NOT FOUND OR NOT ((p_actor IN (j.homeowner_id,j.payer_user_id,j.contractor_id) AND
       p_peer IN (j.homeowner_id,j.payer_user_id,j.contractor_id)) IS TRUE OR
       EXISTS(SELECT 1 FROM public.messages WHERE job_id=j.id AND
       ((sender_id=p_peer AND receiver_id=p_actor) OR (sender_id=p_actor AND receiver_id=p_peer)))) THEN
  RAISE EXCEPTION 'Conversation unavailable' USING ERRCODE='42501'; END IF;
 INSERT INTO public.contact_blocks(blocker_id,blocked_id) VALUES(p_actor,p_peer) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.notification_queue SET status='cancelled',updated_at=now() WHERE status IN ('pending','failed_push','failed')
   AND notification_type IN ('message','new_message','message_received','video_call','video_call_invitation')
   AND ((user_id=p_actor AND metadata->>'senderId'=p_peer::text) OR (user_id=p_peer AND metadata->>'senderId'=p_actor::text)
   OR (user_id IN (p_actor,p_peer) AND metadata->>'jobId'=j.id::text));
 UPDATE public.video_call_invitations SET status='declined',responded_at=now()
  WHERE status='pending' AND ((from_user_id=p_actor AND to_user_id=p_peer) OR (from_user_id=p_peer AND to_user_id=p_actor));
 UPDATE public.video_calls SET status='cancelled',updated_at=now()
  WHERE status IN ('scheduled','pending') AND ((initiator_id=p_actor AND participant_id=p_peer) OR (participant_id=p_actor AND initiator_id=p_peer));
 IF j.status NOT IN ('completed','cancelled') AND (p_actor IN (j.homeowner_id,j.payer_user_id,j.contractor_id)) IS TRUE THEN
  ticket:=public.create_support_case(p_actor,NULL,'Help coordinating work without direct contact',
    'Direct contact has been paused. Please coordinate essential access and handover through support. Do not share private contact details.',
    'safety','urgent',j.id,gen_random_uuid());
 END IF;
 RETURN ticket;
END $$;

-- Serialize sends and blocks on a stable unordered pair, including service-role
-- sends, older app builds, reactions, and video invitations.
CREATE FUNCTION public.guard_direct_contact() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; b uuid;
BEGIN
 IF TG_TABLE_NAME='messages' THEN a:=NEW.sender_id; b:=NEW.receiver_id;
 ELSIF TG_TABLE_NAME='message_reactions' THEN SELECT sender_id,receiver_id INTO a,b FROM public.messages WHERE id=NEW.message_id;
 ELSIF TG_TABLE_NAME='video_calls' THEN
   IF NEW.status IN ('cancelled','missed','ended') THEN RETURN NEW; END IF;
   a:=NEW.initiator_id; b:=NEW.participant_id;
 ELSIF TG_TABLE_NAME='video_call_invitations' THEN
   IF NEW.status IN ('declined','expired') THEN RETURN NEW; END IF;
   a:=NEW.from_user_id; b:=NEW.to_user_id;
 END IF;
 IF a IS NULL OR b IS NULL THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(least(a,b)::text||greatest(a,b)::text,0));
 IF public.contact_blocked(a,b) THEN
   RAISE EXCEPTION 'Direct contact is unavailable. Coordinate essential work through support.' USING ERRCODE='PT403';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_direct_contact BEFORE INSERT OR UPDATE OF sender_id,receiver_id ON public.messages
 FOR EACH ROW EXECUTE FUNCTION public.guard_direct_contact();
CREATE TRIGGER guard_direct_contact BEFORE INSERT OR UPDATE ON public.message_reactions
 FOR EACH ROW EXECUTE FUNCTION public.guard_direct_contact();
CREATE TRIGGER guard_direct_contact BEFORE INSERT OR UPDATE ON public.video_calls
 FOR EACH ROW EXECUTE FUNCTION public.guard_direct_contact();
CREATE TRIGGER guard_direct_contact BEFORE INSERT OR UPDATE ON public.video_call_invitations
 FOR EACH ROW EXECUTE FUNCTION public.guard_direct_contact();

-- The client cannot choose the reported author, copy evidence into the case
-- or report a private message that was not sent to them.
CREATE FUNCTION public.report_safety_content(p_actor uuid,p_kind text,p_subject uuid,p_reason text,p_details text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE subject jsonb; author uuid; ticket uuid; message_job uuid; case_job uuid;
BEGIN
 IF p_reason IS NULL OR p_reason NOT IN ('harassment','unsafe','fake','incentive','other') OR
    p_kind IS NULL OR p_kind NOT IN ('message','review','reply') OR coalesce(length(btrim(p_details)),0) NOT BETWEEN 5 AND 1500 THEN
  RAISE EXCEPTION 'Invalid report' USING ERRCODE='23514'; END IF;
 IF p_kind='message' THEN
  SELECT to_jsonb(m),sender_id,job_id INTO subject,author,message_job FROM public.messages m
   WHERE m.id=p_subject AND m.receiver_id=p_actor AND m.message_type IS DISTINCT FROM 'system' FOR SHARE;
  -- A recipient can report a message even after reassignment or before a bid
  -- is accepted. Keep the original job in restricted evidence. Only link a
  -- customer-facing support case when the actor still participates in it.
  SELECT j.id INTO case_job FROM public.jobs j
   WHERE j.id=message_job AND p_actor IN (j.homeowner_id,j.contractor_id,j.payer_user_id) FOR SHARE;
 ELSE
  SELECT to_jsonb(r),CASE WHEN p_kind='reply' THEN r.reviewee_id ELSE r.reviewer_id END INTO subject,author
   FROM public.reviews r WHERE r.id=p_subject AND
    (p_kind='review' OR (r.response IS NOT NULL AND r.response_published_at<=now() AND r.response_blocked_by_admin IS FALSE)) FOR SHARE;
 END IF;
 IF p_actor IS NULL OR author IS NULL OR author=p_actor THEN
   RAISE EXCEPTION 'Content unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||p_subject::text||p_kind,0));
 SELECT ticket_id INTO ticket FROM public.safety_reports WHERE reporter_id=p_actor AND kind=p_kind AND subject_id=p_subject AND decision IS NULL;
 IF FOUND THEN RETURN ticket; END IF;
 ticket:=public.create_support_case(p_actor,NULL,'Content safety review ('||p_kind||', '||p_reason||')',
    btrim(p_details),'safety','urgent',case_job,gen_random_uuid());
 INSERT INTO public.safety_reports(reporter_id,author_id,kind,subject_id,reason,evidence,ticket_id)
 VALUES(p_actor,author,p_kind,p_subject,p_reason,subject,ticket);
 RETURN ticket;
END $$;

CREATE FUNCTION public.appeal_safety_decision(p_actor uuid,p_report uuid,p_details text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r public.safety_reports; ticket uuid;
BEGIN
 SELECT * INTO r FROM public.safety_reports WHERE id=p_report FOR UPDATE;
 IF NOT FOUND OR p_actor IS NULL OR r.decision IS NULL OR
   p_actor<>(CASE WHEN r.decision='removed' THEN r.author_id ELSE r.reporter_id END) THEN
  RAISE EXCEPTION 'No appeal available' USING ERRCODE='42501'; END IF;
 IF r.appeal_ticket_id IS NOT NULL THEN RETURN r.appeal_ticket_id; END IF;
 IF coalesce(length(btrim(p_details)),0) NOT BETWEEN 5 AND 1500 THEN RAISE EXCEPTION 'Enter appeal details' USING ERRCODE='23514'; END IF;
 ticket:=public.create_support_case(p_actor,NULL,'Content safety appeal ('||r.kind||')',btrim(p_details),'safety','urgent',NULL,gen_random_uuid());
 UPDATE public.safety_reports SET appeal_ticket_id=ticket WHERE id=r.id;
 IF EXISTS(SELECT 1 FROM public.support_tickets WHERE id=ticket AND assigned_to=r.decided_by) THEN
   UPDATE public.support_tickets SET assigned_to=NULL,revision=revision+1,escalated_at=now() WHERE id=ticket;
   INSERT INTO public.support_case_events(ticket_id,action,details) VALUES(ticket,'independent_reviewer_required','{}');
 END IF;
 RETURN ticket;
END $$;

-- Keep the original message ID, participants and timestamps. Quarantine reviews
-- in the restricted snapshot so all public rating aggregations exclude them.
-- A successful appeal restores only that original, unchanged version.
CREATE FUNCTION public.moderate_safety_report(p_ticket uuid,p_admin uuid,p_revision integer,p_action text,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t public.support_tickets; r public.safety_reports; appeal boolean; remove_item boolean; restore_item boolean; change_count int;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_admin AND role='admin' AND deleted_at IS NULL) THEN
   RAISE EXCEPTION 'Active administrator required' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.safety_reports WHERE ticket_id=p_ticket OR appeal_ticket_id=p_ticket FOR UPDATE;
 IF NOT FOUND OR p_admin IN(r.author_id,r.reporter_id) THEN RAISE EXCEPTION 'Independent reviewer required' USING ERRCODE='42501'; END IF;
 appeal:=r.appeal_ticket_id IS NOT DISTINCT FROM p_ticket;
 SELECT * INTO t FROM public.support_tickets WHERE id=p_ticket FOR UPDATE;
 IF NOT FOUND OR t.assigned_to IS DISTINCT FROM p_admin OR t.revision IS DISTINCT FROM p_revision OR
    t.status NOT IN ('open','in_progress') OR p_action IS NULL OR coalesce(length(btrim(p_reason)),0) NOT BETWEEN 10 AND 500 OR
    (appeal AND (r.appeal_decision IS NOT NULL OR r.decided_by=p_admin OR p_action NOT IN('escalate','upheld','reversed'))) OR
    (NOT appeal AND (r.decision IS NOT NULL OR p_action NOT IN('escalate','removed','retained'))) THEN
  RAISE EXCEPTION 'Check the current assignment, independence and decision' USING ERRCODE='23514'; END IF;

 IF p_action='escalate' THEN
   UPDATE public.support_tickets SET priority='urgent',escalated_at=now(),status='in_progress',revision=revision+1,
     updated_at=now() WHERE id=t.id;
   INSERT INTO public.support_case_events(ticket_id,actor_id,action,details)
   VALUES(t.id,p_admin,'safety_escalated',jsonb_build_object('reason',p_reason));
   RETURN;
 END IF;
 remove_item:=p_action='removed' OR (p_action='reversed' AND r.decision='retained');
 restore_item:=p_action='reversed' AND r.decision='removed';
 PERFORM pg_advisory_xact_lock(hashtextextended(r.subject_id::text,0));
 IF remove_item THEN
  IF r.kind='message' THEN
   UPDATE public.messages m SET content='[Message removed after safety review]',attachment_url=NULL,message_type='system'
   WHERE m.id=r.subject_id AND m.sender_id=r.author_id AND m.content=r.evidence->>'content'
     AND m.attachment_url IS NOT DISTINCT FROM r.evidence->>'attachment_url';
  ELSIF r.kind='reply' THEN
   UPDATE public.reviews SET response=NULL,response_blocked_by_admin=true,response_published_at=NULL
   WHERE id=r.subject_id AND reviewee_id=r.author_id AND response=r.evidence->>'response';
  ELSE
   DELETE FROM public.reviews rv WHERE rv.id=r.subject_id AND to_jsonb(rv)=r.evidence;
  END IF;
  GET DIAGNOSTICS change_count = ROW_COUNT;
 ELSIF restore_item THEN
  IF r.kind='message' THEN
   UPDATE public.messages SET content=r.evidence->>'content',attachment_url=r.evidence->>'attachment_url',
     message_type=r.evidence->>'message_type'
    WHERE id=r.subject_id AND sender_id=r.author_id AND content='[Message removed after safety review]' AND message_type='system';
  ELSIF r.kind='reply' THEN
   UPDATE public.reviews SET response=r.evidence->>'response',response_blocked_by_admin=false,
     response_published_at=(r.evidence->>'response_published_at')::timestamptz
    WHERE id=r.subject_id AND reviewee_id=r.author_id AND response_blocked_by_admin AND response IS NULL;
  ELSE
   -- Allow only this approved restoration through the replacement guard.
   UPDATE public.safety_reports SET appeal_decision='reversed' WHERE id=r.id;
   INSERT INTO public.reviews SELECT * FROM jsonb_populate_record(NULL::public.reviews,r.evidence) ON CONFLICT DO NOTHING;
  END IF;
  GET DIAGNOSTICS change_count = ROW_COUNT;
 END IF;
 IF change_count=0 THEN
   RAISE EXCEPTION 'Content changed or already moderated. Escalate for reconciliation.' USING ERRCODE='23514'; END IF;
 IF appeal THEN
   UPDATE public.safety_reports SET appeal_decision=p_action,appeal_decided_by=p_admin,appeal_decided_at=now() WHERE id=r.id;
 ELSE
   UPDATE public.safety_reports SET decision=p_action,decided_by=p_admin,decided_at=now() WHERE id=r.id;
 END IF;
 UPDATE public.support_tickets SET status='resolved',revision=revision+1,updated_at=now() WHERE id=t.id;
 INSERT INTO public.support_case_events(ticket_id,actor_id,action,details) VALUES(t.id,p_admin,'safety_decision',
   jsonb_build_object('report',r.id,'action',p_action,'reason',p_reason,'appeal',appeal));
 INSERT INTO public.customer_communication_outbox(event_key,recipient_id,recipient_email,channel,subject,body,action_url)
 SELECT 'safety:'||t.id||':'||p.id,p.id,p.email,'email','Safety review update',
   'A '||r.kind||' review has been decided. Open Help and support for the outcome and available appeal options.','/account/help'
 FROM public.profiles p WHERE (p.id=r.reporter_id OR (p.id=r.author_id AND (remove_item OR r.decision='removed')))
  AND p.deleted_at IS NULL AND p.email IS NOT NULL ON CONFLICT(event_key) DO NOTHING;
END $$;

CREATE FUNCTION public.guard_safety_case_closure() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.status IN ('resolved','closed') AND EXISTS(
   SELECT FROM public.safety_reports WHERE (ticket_id=NEW.id AND decision IS NULL)
     OR (appeal_ticket_id=NEW.id AND appeal_decision IS NULL)) THEN
   RAISE EXCEPTION 'Review the safety report before closing this case' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_safety_case_closure BEFORE UPDATE OF status ON public.support_tickets
 FOR EACH ROW EXECUTE FUNCTION public.guard_safety_case_closure();

CREATE FUNCTION public.guard_review_replacement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.job_id IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.safety_reports r WHERE r.kind='review' AND r.author_id=NEW.reviewer_id
    AND r.evidence->>'job_id'=NEW.job_id::text AND r.evidence->>'reviewee_id'=NEW.reviewee_id::text
    AND ((r.decision='removed' AND r.appeal_decision IS DISTINCT FROM 'reversed') OR
         (r.decision='retained' AND r.appeal_decision='reversed'))
 ) THEN
   RAISE EXCEPTION 'The original review is under moderation. Appeal through support.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_review_replacement BEFORE INSERT OR UPDATE OF job_id,reviewer_id,reviewee_id ON public.reviews
 FOR EACH ROW EXECUTE FUNCTION public.guard_review_replacement();
REVOKE ALL ON FUNCTION public.guard_review_replacement() FROM PUBLIC,anon,authenticated;

REVOKE ALL ON FUNCTION public.contact_blocked(uuid,uuid),public.guard_direct_contact(),public.guard_safety_case_closure(),
 public.set_contact_block(uuid,uuid,uuid,boolean),public.report_safety_content(uuid,text,uuid,text,text),
 public.appeal_safety_decision(uuid,uuid,text),public.moderate_safety_report(uuid,uuid,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.contact_blocked(uuid,uuid),public.set_contact_block(uuid,uuid,uuid,boolean),
 public.report_safety_content(uuid,text,uuid,text,text),public.appeal_safety_decision(uuid,uuid,text),
 public.moderate_safety_report(uuid,uuid,integer,text,text) TO service_role;
