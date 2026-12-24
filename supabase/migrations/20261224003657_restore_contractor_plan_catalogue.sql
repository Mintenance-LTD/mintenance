-- Keep migrated environments in sync with the plan limits in supabase/seed.sql.
-- Existing plan settings are authoritative. No subscriptions or Stripe records change.
INSERT INTO public.subscription_features (
  plan_type, max_jobs, max_active_jobs, priority_support, advanced_analytics,
  custom_branding, api_access, platform_fee_rate
) VALUES
  ('free',          3,    3, false, false, false, false, 0.1200),
  ('basic',        10,    3, false, false, false, false, 0.1200),
  ('professional', NULL, NULL, true, true, false, false, 0.0800),
  ('enterprise',   NULL, NULL, true, true, true,  true,  0.0500)
ON CONFLICT (plan_type) DO NOTHING;
