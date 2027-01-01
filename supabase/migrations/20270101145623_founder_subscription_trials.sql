BEGIN;

-- Close the old award window. Existing grants and their notices are permanent.
DROP TRIGGER IF EXISTS trg_auto_grant_early_access ON public.profiles;

-- A row is a durable reservation, not access. Abandoning a checkout must not
-- start the clock, consume a trial or change an existing free subscription.
CREATE TABLE public.subscription_trials (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('homeowner','contractor')),
  plan_type text NOT NULL,
  billing_cycle text NOT NULL CHECK (billing_cycle IN ('monthly','yearly')),
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id text,
  price_id text,
  session_id text UNIQUE,
  subscription_id text UNIQUE,
  started_at timestamptz,
  trial_end timestamptz,
  CHECK ((role='homeowner' AND plan_type IN ('landlord','agency'))
      OR (role='contractor' AND plan_type IN ('professional','enterprise'))),
  CHECK (session_id IS NULL OR (customer_id IS NOT NULL AND price_id IS NOT NULL)),
  CHECK ((subscription_id IS NULL AND started_at IS NULL AND trial_end IS NULL)
    OR (subscription_id IS NOT NULL AND session_id IS NOT NULL AND
        started_at IS NOT NULL AND trial_end IS NOT NULL AND trial_end > started_at))
);
ALTER TABLE public.subscription_trials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_trials FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_trials TO service_role;

-- Serialize competing requests from mobile and web across both account roles.
-- 'standard' means a previous paid subscription or trial, never a new buyer.
CREATE FUNCTION public.reserve_subscription_trial(p_user uuid,p_role text,p_plan text,p_cycle text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.subscription_trials;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=p_user AND role=p_role FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM public.early_access_grants WHERE user_id=p_user AND grant_type='max_subscription_features') THEN
    RETURN jsonb_build_object('kind','founder');
  END IF;
  SELECT * INTO r FROM public.subscription_trials WHERE user_id=p_user FOR UPDATE;
  IF r.subscription_id IS NOT NULL THEN RETURN jsonb_build_object('kind','standard'); END IF;
  IF r.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.homeowner_subscriptions WHERE homeowner_id=p_user
           AND status IN ('active','past_due','unpaid','trial','canceled'))
      OR EXISTS (SELECT 1 FROM public.contractor_subscriptions WHERE contractor_id=p_user
           AND plan_type IN ('professional','enterprise') AND status NOT IN ('expired','free')) THEN
      RETURN jsonb_build_object('kind','standard');
    END IF;
    IF EXISTS (SELECT 1 FROM public.homeowner_subscriptions WHERE homeowner_id=p_user AND status='incomplete') THEN
      RETURN jsonb_build_object('kind','incomplete');
    END IF;
    INSERT INTO public.subscription_trials(user_id,role,plan_type,billing_cycle)
      VALUES (p_user,p_role,p_plan,p_cycle) RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('kind','trial','reservation',to_jsonb(r));
END $$;

-- The caller has verified the completed hosted session and re-read its
-- subscription from Stripe. Link it once, even if the return page and
-- webhooks race. The existing sync_* functions apply the actual entitlement.
CREATE FUNCTION public.link_subscription_trial(p_user uuid,p_reservation uuid,p_customer text,p_session text,
  p_subscription text,p_price text,p_started timestamptz,p_end timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.subscription_trials;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=p_user AND stripe_customer_id=p_customer FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Customer mismatch'; END IF;
  SELECT * INTO r FROM public.subscription_trials WHERE user_id=p_user AND id=p_reservation
    AND session_id=p_session AND customer_id=p_customer AND price_id=p_price FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid trial checkout'; END IF;
  IF r.subscription_id=p_subscription THEN RETURN; END IF;
  IF r.subscription_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.early_access_grants WHERE user_id=p_user
      AND grant_type='max_subscription_features') OR NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id=p_user AND role=r.role)
    THEN RAISE EXCEPTION 'Ineligible trial'; END IF;
  IF r.role='homeowner' THEN
    INSERT INTO public.homeowner_subscriptions(id,homeowner_id,stripe_customer_id,stripe_subscription_id,
      stripe_price_id,plan_type,plan_name,status,amount,currency,metadata)
      VALUES(r.id,p_user,p_customer,p_subscription,p_price,r.plan_type,'Homeowner '||initcap(r.plan_type),
        'incomplete',CASE WHEN r.plan_type='landlord' THEN CASE WHEN r.billing_cycle='monthly' THEN 24.99 ELSE 249 END
          ELSE CASE WHEN r.billing_cycle='monthly' THEN 49.99 ELSE 499 END END,
          'gbp',jsonb_build_object('billingCycle',r.billing_cycle));
  ELSE
    UPDATE public.contractor_subscriptions SET status='canceled',canceled_at=now(),updated_at=now()
      WHERE contractor_id=p_user AND plan_type IN ('free','basic') AND status IN ('free','trial','active');
    INSERT INTO public.contractor_subscriptions(id,contractor_id,stripe_customer_id,stripe_subscription_id,
      stripe_price_id,plan_type,plan_name,status,amount,currency,billing_cycle)
      VALUES(r.id,p_user,p_customer,p_subscription,p_price,r.plan_type,
        CASE WHEN r.plan_type='professional' THEN 'Professional' ELSE 'Business' END,
        'unpaid',(CASE WHEN r.plan_type='professional' THEN 29 ELSE 99 END)
        * (CASE WHEN r.billing_cycle='yearly' THEN 10 ELSE 1 END),'gbp',r.billing_cycle);
  END IF;
  UPDATE public.subscription_trials SET subscription_id=p_subscription,started_at=p_started,trial_end=p_end
   WHERE user_id=p_user;
END $$;
REVOKE ALL ON FUNCTION public.reserve_subscription_trial(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.link_subscription_trial(uuid,uuid,text,text,text,text,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_subscription_trial(uuid,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.link_subscription_trial(uuid,uuid,text,text,text,text,timestamptz,timestamptz) TO service_role;
COMMIT;
