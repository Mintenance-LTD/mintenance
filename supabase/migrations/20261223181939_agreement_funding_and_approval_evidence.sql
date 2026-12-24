-- The signed agreement is the source of the gross price. Never edit an existing
-- signature, infer consent, or retroactively change money already received.
ALTER TABLE public.payment_funding_reservations ADD COLUMN contract_version integer;
ALTER TABLE public.escrow_transactions
  ADD COLUMN approval_source text CHECK (approval_source IN ('inspection','automatic')),
  ADD COLUMN approval_actor_id uuid,
  ADD COLUMN approved_completed_at timestamptz,
  ADD COLUMN evidence_review_ticket_id uuid REFERENCES public.support_tickets(id);
ALTER TABLE public.support_tickets
  ADD COLUMN cancellation_contract_id uuid UNIQUE REFERENCES public.contracts(id),
  ADD COLUMN cancellation_decision text CHECK (cancellation_decision IN ('stop','reviewed_settlement'));

-- A quote amendment already updates the bid before updating the unsigned draft.
-- Recheck at each signature as well, including drafts created before this guard.
CREATE FUNCTION public.check_agreement_price() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE b public.bids;
BEGIN
 IF NEW.status='cancelled' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF (OLD.homeowner_signed_at IS NOT NULL OR OLD.contractor_signed_at IS NOT NULL)
     AND ROW(NEW.contract_version,NEW.amount,NEW.job_id,NEW.contractor_id,NEW.homeowner_id,NEW.terms->>'bid_id',NEW.quote_id)
      IS DISTINCT FROM ROW(OLD.contract_version,OLD.amount,OLD.job_id,OLD.contractor_id,OLD.homeowner_id,OLD.terms->>'bid_id',OLD.quote_id) THEN
    RAISE EXCEPTION 'Signed agreement revision is immutable' USING ERRCODE='23514';
  END IF;
  IF ROW(NEW.amount,NEW.contract_version,NEW.quote_id,NEW.terms->>'bid_id',NEW.homeowner_signed_at,
         NEW.contractor_signed_at,NEW.status) IS NOT DISTINCT FROM
     ROW(OLD.amount,OLD.contract_version,OLD.quote_id,OLD.terms->>'bid_id',OLD.homeowner_signed_at,
         OLD.contractor_signed_at,OLD.status) THEN RETURN NEW; END IF;
 END IF;
 IF NEW.status NOT IN ('draft','pending_contractor','pending_homeowner','accepted') THEN RETURN NEW; END IF;
 SELECT * INTO b FROM public.bids WHERE job_id=NEW.job_id AND contractor_id=NEW.contractor_id
   AND status='accepted' FOR SHARE;
 IF NOT FOUND OR NEW.amount IS DISTINCT FROM b.amount OR NEW.amount<=0 OR NEW.amount>100000 OR
    coalesce(NEW.contract_version,0)<1 OR
    (NEW.terms->>'bid_id' IS NOT NULL AND NEW.terms->>'bid_id'<>b.id::text) OR
    (NEW.quote_id IS NOT NULL AND NEW.quote_id IS DISTINCT FROM b.quote_id) OR
    NEW.cancellation_requested_at IS NOT NULL THEN
   RAISE EXCEPTION 'Agreement does not match the current accepted bid or is under review' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_agreement_price BEFORE INSERT OR UPDATE ON public.contracts
 FOR EACH ROW EXECUTE FUNCTION public.check_agreement_price();

CREATE OR REPLACE FUNCTION public.reserve_payment_funding(p_actor_id uuid,p_job_id uuid,p_bid_id uuid,
 p_contract_id uuid,p_request_key text,p_gross_minor integer)
RETURNS SETOF public.payment_funding_reservations
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.contracts; j public.jobs; b public.bids; r public.payment_funding_reservations;
 new_id uuid:=gen_random_uuid(); credit integer;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id FOR UPDATE;
 IF NOT FOUND OR p_actor_id IS NULL OR coalesce(j.payer_user_id,j.homeowner_id) IS DISTINCT FROM p_actor_id THEN
  RAISE EXCEPTION 'Payment payer is not authorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.contracts WHERE id=p_contract_id AND job_id=j.id AND status='accepted'
   AND contractor_id=j.contractor_id AND cancellation_requested_at IS NULL
   AND homeowner_signed_at IS NOT NULL AND contractor_signed_at IS NOT NULL FOR SHARE;
 IF NOT FOUND OR c.contract_version IS NULL OR c.amount*100 IS DISTINCT FROM p_gross_minor OR
    (c.terms->>'bid_id' IS NOT NULL AND c.terms->>'bid_id'<>p_bid_id::text) THEN
   RAISE EXCEPTION 'Review current signed agreement before funding' USING ERRCODE='23514';
 END IF;
 SELECT * INTO b FROM public.bids WHERE id=p_bid_id AND job_id=j.id
  AND contractor_id=j.contractor_id AND status='accepted' FOR SHARE;
 IF NOT FOUND OR p_gross_minor IS NULL OR p_gross_minor<=0 OR round(b.amount*100)<>p_gross_minor
  OR b.amount IS DISTINCT FROM c.amount OR p_gross_minor > 10000000 THEN
  RAISE EXCEPTION 'Payment terms do not match accepted records' USING ERRCODE='23514'; END IF;
 IF p_request_key IS NULL OR length(p_request_key)=0 THEN
  RAISE EXCEPTION 'Payment request identity required' USING ERRCODE='22023'; END IF;
 SELECT * INTO r FROM public.payment_funding_reservations WHERE request_key=p_request_key FOR UPDATE;
 IF NOT FOUND THEN
  SELECT * INTO r FROM public.payment_funding_reservations WHERE job_id=j.id AND state IN('reserved','attached') FOR UPDATE;
 END IF;
 IF FOUND THEN
  IF r.job_id<>j.id OR r.bid_id<>b.id OR r.contract_id<>p_contract_id OR r.payer_id<>p_actor_id
    OR r.payee_id<>j.contractor_id OR r.gross_minor<>p_gross_minor OR coalesce(r.contract_version,1)<>c.contract_version OR r.state='cancelled' THEN
   RAISE EXCEPTION 'Payment reservation changed or was cancelled' USING ERRCODE='23514'; END IF;
  RETURN NEXT r; RETURN;
 END IF;
 IF EXISTS(SELECT FROM public.escrow_transactions WHERE job_id=j.id
  AND status NOT IN('failed','cancelled','refunded')) THEN
  RAISE EXCEPTION 'Job already has an active escrow' USING ERRCODE='23514'; END IF;
 credit:=public.spend_user_credit(p_actor_id,greatest(0,p_gross_minor-100),'escrow_funding_reservation',new_id);
 INSERT INTO public.payment_funding_reservations(id,request_key,job_id,bid_id,contract_id,payer_id,payee_id,
  gross_minor,cash_minor,credit_minor,contract_version)
 VALUES(new_id,p_request_key,j.id,b.id,p_contract_id,p_actor_id,j.contractor_id,
  p_gross_minor,p_gross_minor-credit,credit,c.contract_version) RETURNING * INTO r;
 RETURN NEXT r;
END $$;


-- Preserve one urgent case per agreement, including repeated requests with new
-- client keys. A notice records a hold, never an automatic refund or payout.
CREATE OR REPLACE FUNCTION public.request_contract_cancellation(p_contract uuid,p_customer uuid,p_message text,p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.contracts; ticket uuid; j public.jobs;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=(SELECT job_id FROM public.contracts WHERE id=p_contract) FOR UPDATE;
 SELECT * INTO c FROM public.contracts WHERE id=p_contract AND job_id=j.id FOR UPDATE;
 IF NOT FOUND OR p_customer IS NULL OR (p_customer IS DISTINCT FROM c.homeowner_id AND p_customer IS DISTINCT FROM j.payer_user_id)
 THEN RAISE EXCEPTION 'Contract access denied' USING ERRCODE='42501'; END IF;
 SELECT id INTO ticket FROM public.support_tickets WHERE cancellation_contract_id=c.id;
 IF FOUND THEN RETURN ticket; END IF;
 IF c.status IS DISTINCT FROM 'accepted' THEN
   RAISE EXCEPTION 'An accepted agreement is required' USING ERRCODE='23514'; END IF;
 ticket:=public.create_support_case(p_customer,NULL,'Cancellation notice: '||coalesce(c.title,c.id::text),p_message,'cancellation','urgent',c.job_id,p_request);
 UPDATE public.support_tickets SET cancellation_contract_id=c.id WHERE id=ticket AND job_id=j.id
    AND category='cancellation' AND cancellation_contract_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request identity already used' USING ERRCODE='23514'; END IF;
 UPDATE public.contracts SET cancellation_requested_at=coalesce(cancellation_requested_at,now()) WHERE id=c.id;
 UPDATE public.escrow_transactions SET
  admin_hold_status=CASE WHEN admin_hold_status='admin_hold' THEN 'admin_hold' ELSE 'pending_review' END,
  auto_release_enabled=false, updated_at=now()
 WHERE job_id=c.job_id AND status IN ('pending','held','awaiting_homeowner_approval','pending_review');
 INSERT INTO public.customer_communication_outbox(event_key,recipient_id,recipient_email,channel,subject,body,action_url)
 SELECT 'cancellation:'||c.id||':'||p.id,p.id,p.email,'email','Cancellation notice received',
  'Contract: '||c.id||E'\nReceived at: '||now()||E'\n\n'||p_message||E'\n\nPayment adjustments are reviewed separately. Case: '||ticket,'/support'
 FROM public.profiles p WHERE p.id IN (c.contractor_id,p_customer,j.payer_user_id,c.homeowner_id) ON CONFLICT(event_key) DO NOTHING;
 RETURN ticket;
END $$;

-- The assigned operator documents a classification only. This does not start
-- work, grant automatic release, collect more money, or approve a transfer.
CREATE FUNCTION public.classify_cancellation(p_ticket uuid,p_admin uuid,p_revision integer,p_decision text,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t public.support_tickets; c public.contracts; j public.jobs;
BEGIN
 IF p_admin IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_admin AND role='admin' AND deleted_at IS NULL)
 THEN RAISE EXCEPTION 'Current administrator required' USING ERRCODE='42501'; END IF;
 SELECT * INTO j FROM public.jobs WHERE id=(SELECT job_id FROM public.support_tickets WHERE id=p_ticket) FOR UPDATE;
 SELECT * INTO t FROM public.support_tickets WHERE id=p_ticket FOR UPDATE;
 IF NOT FOUND OR t.assigned_to IS DISTINCT FROM p_admin OR t.revision IS DISTINCT FROM p_revision OR
    t.category IS DISTINCT FROM 'cancellation' OR t.cancellation_decision IS NOT NULL OR
    t.status NOT IN ('open','in_progress') OR p_decision IS NULL OR p_decision NOT IN ('stop','reviewed_settlement') OR
    coalesce(length(btrim(p_reason)),0) NOT BETWEEN 10 AND 500 THEN
  RAISE EXCEPTION 'Review the assigned open case before classifying this notice' USING ERRCODE='23514'; END IF;
 SELECT * INTO c FROM public.contracts WHERE id=t.cancellation_contract_id AND job_id=j.id AND cancellation_requested_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cancellation notice missing' USING ERRCODE='23514'; END IF;
 UPDATE public.support_tickets SET cancellation_decision=p_decision,revision=revision+1,updated_at=now() WHERE id=t.id;
 INSERT INTO public.support_case_events(ticket_id,actor_id,action,details)
 VALUES(t.id,p_admin,'cancellation_classified',jsonb_build_object('decision',p_decision,'reason',p_reason));
 INSERT INTO public.customer_communication_outbox(event_key,recipient_id,recipient_email,channel,subject,body,action_url)
 SELECT 'cancellation-decision:'||c.id||':'||p.id,p.id,p.email,'email','Cancellation review update',
    'Agreement '||c.id||E'\n'||CASE WHEN p_decision='stop' THEN 'Payment release remains stopped.'
      ELSE 'An administrator may now review a settlement for work already supplied.' END||
    E'\nThis decision does not move money. Contact support with case '||t.id||' if you disagree.','/support'
 FROM public.profiles p WHERE p.id IN (c.contractor_id,c.homeowner_id,j.payer_user_id) ON CONFLICT(event_key) DO NOTHING;
END $$;

-- A late provider callback is accounted for even if a cancellation arrived
-- during 3DS. It lands in review and cannot silently reopen the release path.
CREATE FUNCTION public.protect_agreement_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.contracts; b public.bids; j public.jobs; valid boolean; funding_version integer;
BEGIN
 IF NEW.job_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.status='release_pending' AND NEW.release_reason='refund_pending' THEN RETURN NEW; END IF;
 IF NEW.status NOT IN('pending','held','release_pending') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.status=NEW.status THEN RETURN NEW; END IF;
 SELECT * INTO j FROM public.jobs WHERE id=NEW.job_id FOR UPDATE;
 SELECT * INTO c FROM public.contracts WHERE job_id=j.id AND status='accepted' FOR SHARE;
 SELECT * INTO b FROM public.bids WHERE job_id=j.id AND contractor_id=j.contractor_id AND status='accepted' FOR SHARE;
 SELECT contract_version INTO funding_version FROM public.payment_funding_reservations
   WHERE id::text=NEW.metadata->>'funding_reservation_id' OR escrow_id=NEW.id;
 valid:=c.id IS NOT NULL AND b.id IS NOT NULL AND c.amount=NEW.amount AND c.amount=b.amount AND
    c.contractor_id=NEW.payee_id AND j.contractor_id=NEW.payee_id AND coalesce(j.payer_user_id,j.homeowner_id)=NEW.payer_id AND
    c.homeowner_signed_at IS NOT NULL AND c.contractor_signed_at IS NOT NULL AND
    coalesce(NEW.metadata->>'contract_id','')=c.id::text AND coalesce(NEW.metadata->>'bid_id','')=b.id::text AND
    coalesce(funding_version::text,NEW.metadata->>'contract_version','1')=c.contract_version::text;
 IF NEW.status='release_pending' THEN
   IF valid IS NOT TRUE OR
      (NEW.release_reason='auto_release' AND (
        (NEW.approved_completed_at IS NOT NULL AND NEW.approved_completed_at IS DISTINCT FROM j.completed_at)
        OR (NEW.approval_source='inspection' AND NEW.approval_actor_id IS DISTINCT FROM NEW.payer_id)
        OR EXISTS(SELECT 1 FROM public.disputes WHERE job_id=j.id AND status='escalated')))
      OR (c.cancellation_requested_at IS NOT NULL AND
      (NEW.release_reason IS DISTINCT FROM 'admin_release_pending' OR NOT EXISTS (
        SELECT 1 FROM public.support_tickets WHERE cancellation_contract_id=c.id AND cancellation_decision='reviewed_settlement'
      ))) THEN RAISE EXCEPTION 'Payment requires agreement review before release' USING ERRCODE='23514'; END IF;
 ELSIF valid IS NOT TRUE OR c.cancellation_requested_at IS NOT NULL THEN
   IF NEW.status='pending' AND TG_OP='INSERT' AND NEW.metadata->>'source'='embedded-checkout' THEN
     RAISE EXCEPTION 'Payment agreement changed before checkout' USING ERRCODE='23514'; END IF;
   IF NEW.admin_hold_status IS DISTINCT FROM 'admin_hold' THEN NEW.admin_hold_status:='pending_review'; END IF;
   NEW.auto_release_enabled:=false;
   NEW.release_blocked_reason:='Agreement or cancellation needs support review';
   IF NEW.status='held' AND (TG_OP='INSERT' OR OLD.status IN ('pending','failed','cancelled')) THEN NEW.status:='pending_review'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_agreement_payment BEFORE INSERT OR UPDATE OF status ON public.escrow_transactions
 FOR EACH ROW EXECUTE FUNCTION public.protect_agreement_payment();

-- Old notices may already have a unique matching open case. Do not infer a
-- classification from a closed or ambiguous case or reopen the payment.
WITH matches AS (
 SELECT t.id,c.id AS contract_id,
   count(*) OVER (PARTITION BY c.id) AS ticket_count,
   count(*) OVER (PARTITION BY t.id) AS agreement_count
 FROM public.contracts c JOIN public.support_tickets t ON t.job_id=c.job_id
 WHERE c.cancellation_requested_at IS NOT NULL AND t.category='cancellation'
 AND t.status IN ('open','in_progress') AND t.subject='Cancellation notice: '||coalesce(c.title,c.id::text)
)
UPDATE public.support_tickets t SET cancellation_contract_id=m.contract_id
 FROM matches m WHERE t.id=m.id AND m.ticket_count=1 AND m.agreement_count=1;
ALTER TABLE public.support_tickets ADD CONSTRAINT cancellation_decision_before_closure
 CHECK (cancellation_contract_id IS NULL OR cancellation_decision IS NOT NULL OR status IN ('open','in_progress'));

UPDATE public.escrow_transactions e SET auto_release_enabled=false,
 admin_hold_status=CASE WHEN e.admin_hold_status='admin_hold' THEN 'admin_hold' ELSE 'pending_review' END
 WHERE e.status IN ('pending','held','awaiting_homeowner_approval','pending_review') AND
 EXISTS(SELECT FROM public.contracts c WHERE c.job_id=e.job_id AND c.status='accepted' AND c.cancellation_requested_at IS NOT NULL);

-- The existing atomic approval RPC verifies the designated actor, current
-- completion, verified photos and cooling period under the same locks.
-- Store that evidence separately from the mutable payout attempt.
UPDATE public.escrow_transactions e SET
 approval_source=CASE WHEN e.homeowner_inspection_completed THEN 'inspection' ELSE 'automatic' END,
 approval_actor_id=CASE WHEN e.homeowner_inspection_completed THEN e.payer_id END,
 approved_completed_at=j.completed_at
 FROM public.jobs j WHERE j.id=e.job_id AND j.status='completed' AND j.completed_at<=e.homeowner_approval_at
 AND e.status IN ('held','release_pending') AND e.homeowner_approval IS TRUE
 AND e.payer_id=coalesce(j.payer_user_id,j.homeowner_id)
 AND ((e.homeowner_inspection_completed IS TRUE AND e.homeowner_inspection_at=e.homeowner_approval_at
        AND e.release_reason IN ('homeowner_approved','auto_release'))
      OR (e.homeowner_inspection_completed IS FALSE AND e.release_reason='auto_approved'));

CREATE FUNCTION public.capture_approval_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE j public.jobs;
BEGIN
 IF NEW.homeowner_approval IS NOT TRUE THEN
  NEW.approval_source:=NULL; NEW.approval_actor_id:=NULL; NEW.approved_completed_at:=NULL;
  RETURN NEW;
 END IF;
 IF OLD.homeowner_approval IS TRUE THEN
  IF ROW(NEW.approval_source,NEW.approval_actor_id,NEW.approved_completed_at,NEW.homeowner_approval_at)
     IS DISTINCT FROM ROW(OLD.approval_source,OLD.approval_actor_id,OLD.approved_completed_at,OLD.homeowner_approval_at) THEN
   RAISE EXCEPTION 'Approval evidence is immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO j FROM public.jobs WHERE id=NEW.job_id;
 IF NOT FOUND OR j.status IS DISTINCT FROM 'completed' OR j.completed_at IS NULL OR
    NEW.homeowner_approval_at IS NULL OR NEW.payer_id IS DISTINCT FROM coalesce(j.payer_user_id,j.homeowner_id) OR
    EXISTS (SELECT FROM public.contracts WHERE job_id=j.id AND status='accepted' AND cancellation_requested_at IS NOT NULL) THEN
  RAISE EXCEPTION 'Completion no longer available for approval' USING ERRCODE='23514'; END IF;
 NEW.approved_completed_at:=j.completed_at;
 IF NEW.homeowner_inspection_completed IS TRUE AND NEW.release_reason='homeowner_approved' AND
    NEW.homeowner_inspection_at=NEW.homeowner_approval_at THEN
  NEW.approval_source:='inspection'; NEW.approval_actor_id:=NEW.payer_id;
 ELSIF NEW.release_reason='auto_approved' AND NEW.homeowner_inspection_completed IS FALSE
   AND OLD.evidence_review_ticket_id IS NULL AND OLD.auto_approval_date<=now()
   AND OLD.photo_verification_status='verified' AND OLD.photo_verification_score BETWEEN 0.7 AND 1
   AND OLD.photo_quality_passed AND OLD.geolocation_verified AND OLD.timestamp_verified
   AND coalesce(OLD.before_after_comparison_score,1)>=0.6 THEN
  NEW.approval_source:='automatic'; NEW.approval_actor_id:=NULL;
 ELSE RAISE EXCEPTION 'Approval needs current evidence or manual review' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER capture_approval_evidence BEFORE UPDATE ON public.escrow_transactions
 FOR EACH ROW EXECUTE FUNCTION public.capture_approval_evidence();

-- Completion through either manual or photo entry gets a review deadline.
-- On rework, evidence from the previous completion is no longer applicable.
CREATE FUNCTION public.schedule_completion_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF OLD.status='completed' AND NEW.status='in_progress' THEN
  UPDATE public.escrow_transactions SET evidence_review_ticket_id=NULL,
   auto_approval_date=NULL,auto_release_date=NULL,photo_verification_score=NULL,
   photo_verification_status=NULL,photo_quality_passed=false,geolocation_verified=false,
   timestamp_verified=false,before_after_comparison_score=NULL
   WHERE job_id=NEW.id AND status IN ('held','awaiting_homeowner_approval') AND homeowner_approval IS NOT TRUE;
 ELSIF NEW.status='completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
  UPDATE public.escrow_transactions SET auto_approval_date=greatest(NEW.completed_at,now())+interval '7 days',homeowner_approval=false
   WHERE job_id=NEW.id AND status IN ('held','awaiting_homeowner_approval') AND homeowner_approval IS NOT TRUE
   AND auto_approval_date IS NULL AND auto_release_enabled IS TRUE AND evidence_review_ticket_id IS NULL
   AND coalesce(admin_hold_status,'none') IN ('none','admin_approved');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER schedule_completion_review AFTER UPDATE OF status ON public.jobs
 FOR EACH ROW EXECUTE FUNCTION public.schedule_completion_review();

-- Never retroactively auto-approve a legacy row with no recorded review clock.
-- Give the payer a fresh review period, preserving original clocks and holds.
UPDATE public.escrow_transactions e SET auto_approval_date=now()+interval '7 days', homeowner_approval=false
 FROM public.jobs j WHERE j.id=e.job_id AND j.status='completed'
 AND e.status IN ('held','awaiting_homeowner_approval') AND e.homeowner_approval IS NOT TRUE
 AND e.auto_approval_date IS NULL AND e.auto_release_enabled IS TRUE
 AND coalesce(e.admin_hold_status,'none') IN ('none','admin_approved');

CREATE FUNCTION public.queue_completion_evidence_review(p_escrow uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE j public.jobs; e public.escrow_transactions; ticket uuid; reason text;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=(SELECT job_id FROM public.escrow_transactions WHERE id=p_escrow) FOR UPDATE;
 IF NOT FOUND OR j.status IS DISTINCT FROM 'completed' THEN RETURN false; END IF;
 SELECT * INTO e FROM public.escrow_transactions WHERE job_id=j.id AND id=p_escrow FOR UPDATE;
 IF NOT FOUND OR e.status NOT IN ('held','awaiting_homeowner_approval') OR
    e.payer_id IS DISTINCT FROM coalesce(j.payer_user_id,j.homeowner_id) OR e.payee_id IS DISTINCT FROM j.contractor_id OR
    e.auto_release_enabled IS NOT TRUE OR e.homeowner_approval IS TRUE OR e.evidence_review_ticket_id IS NOT NULL OR
    e.auto_approval_date IS NULL OR e.auto_approval_date>now() OR coalesce(e.admin_hold_status,'none') NOT IN ('none','admin_approved') OR
    EXISTS (SELECT FROM public.disputes WHERE job_id=j.id AND status IN ('open','pending','escalated','under_review')) OR
    EXISTS (SELECT FROM public.contracts WHERE job_id=j.id AND status='accepted' AND cancellation_requested_at IS NOT NULL)
 THEN RETURN false; END IF;
 reason:=CASE
   WHEN e.photo_verification_score IS NULL THEN 'No independent completion score is available.'
   WHEN e.photo_verification_score NOT BETWEEN 0.7 AND 1 THEN 'The completion score needs review.'
   WHEN e.photo_verification_status IS DISTINCT FROM 'verified' OR e.photo_quality_passed IS NOT TRUE OR
        e.geolocation_verified IS NOT TRUE OR e.timestamp_verified IS NOT TRUE OR coalesce(e.before_after_comparison_score,1)<0.6
     THEN 'The completion evidence checks are incomplete.'
   ELSE 'Automatic approval could not be confirmed.' END;
 ticket:=public.create_support_case(e.payer_id,NULL,'Completion evidence needs review',
   reason||' Please review the current work and contact the payer. Payment remains held.','payment','urgent',j.id,gen_random_uuid());
 UPDATE public.escrow_transactions SET evidence_review_ticket_id=ticket,auto_release_date=NULL,auto_approval_date=NULL,
   release_blocked_reason=reason,updated_at=now() WHERE id=e.id;
 INSERT INTO public.support_case_events(ticket_id,action,details)
 VALUES(ticket,'completion_review',jsonb_build_object('escrowId',e.id,'completedAt',j.completed_at,
   'reviewDeadline',e.auto_approval_date,'score',e.photo_verification_score,'reason',reason));
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.capture_approval_evidence(),public.schedule_completion_review(),
 public.protect_agreement_payment(),public.check_agreement_price(),
 public.classify_cancellation(uuid,uuid,integer,text,text),
 public.request_contract_cancellation(uuid,uuid,text,uuid),
 public.reserve_payment_funding(uuid,uuid,uuid,uuid,text,integer),
 public.queue_completion_evidence_review(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.classify_cancellation(uuid,uuid,integer,text,text),
 public.request_contract_cancellation(uuid,uuid,text,uuid),
 public.reserve_payment_funding(uuid,uuid,uuid,uuid,text,integer),
 public.queue_completion_evidence_review(uuid) TO service_role;
