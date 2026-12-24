import { serverSupabase } from '@/lib/api/supabaseServer';
import { readExportRows } from './read-export-rows';

// Explicit fields prevent new database columns from silently entering a
// download. In particular, never export MFA material, key safe codes, private
// access instructions, signed media links, staff notes or payment metadata.
const PROFILE_FIELDS =
  'id,email,role,first_name,last_name,phone,address,created_at,updated_at,bio,verified,company_name,license_number,insurance_expiry_date,business_address,is_available,is_visible_on_map,rating,total_jobs_completed,city,country,postcode,latitude,longitude,skills,phone_verified,onboarding_completed,subscription_status,notification_preferences,hourly_rate,years_experience,verification_status';
const SUBSCRIPTION_FIELDS =
  'id,plan_type,plan_name,status,amount,currency,current_period_start,current_period_end,canceled_at,cancel_at_period_end,created_at,updated_at';

export const exportScope =
  'Selected account, marketplace, payment, assessment summary, preference and privacy request records. For files, full assessments or other personal data, contact admin@mintenance.co.uk.';

// All predicates are tied to the verified session. The web client also keeps
// RLS for marketplace reads. Profile and preference tables have limited client
// grants, so the server reads the specific fields for that user only.
export async function readExportCore(userId: string, db = serverSupabase) {
  const profile = await serverSupabase
    .from('profiles')
    .select(PROFILE_FIELDS)
    .eq('id', userId)
    .single();
  if (profile.error || !profile.data)
    throw new Error('Export profile unavailable');
  const sections = {
    jobs: () =>
      db
        .from('jobs')
        .select(
          'id,title,description,status,created_at,updated_at,category,subcategory,priority,payment_status,scheduled_start_date,scheduled_end_date,completed_at,property_id,city,urgency,assigned_at,started_at,archived_at'
        )
        .or(
          `homeowner_id.eq.${userId},contractor_id.eq.${userId},payer_user_id.eq.${userId}`
        ),
    bids: () =>
      db
        .from('bids')
        .select(
          'id,job_id,amount,description,status,created_at,updated_at,terms,expires_at,message,estimated_duration_days,materials_included,warranty_months,proposed_start_date'
        )
        .eq('contractor_id', userId),
    messages: () =>
      db
        .from('messages')
        .select(
          'id,job_id,sender_id,receiver_id,content,message_type,read,created_at,updated_at'
        )
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`),
    properties: () =>
      db
        .from('properties')
        .select(
          'id,property_name,address,property_type,is_primary,created_at,updated_at,city,postcode,bedrooms,bathrooms,square_footage,year_built,latitude,longitude,country'
        )
        .eq('owner_id', userId),
    escrow_transactions: () =>
      db
        .from('escrow_transactions')
        .select(
          'id,job_id,amount,currency,status,payment_type,released_at,refunded_at,created_at,updated_at'
        )
        .or(`payer_id.eq.${userId},payee_id.eq.${userId}`),
    invoices: () =>
      db
        .from('invoices')
        .select(
          'id,job_id,invoice_number,status,subtotal,tax_amount,total_amount,issue_date,due_date,paid_date,created_at,updated_at,title,description,payment_terms,paid_amount'
        )
        .or(`contractor_id.eq.${userId},client_id.eq.${userId}`),
    reviews: () =>
      db
        .from('reviews')
        .select('id,job_id,rating,comment,created_at,would_recommend')
        .or(`reviewer_id.eq.${userId},reviewee_id.eq.${userId}`),
    contracts: () =>
      db
        .from('contracts')
        .select(
          'id,job_id,status,terms,title,description,start_date,end_date,amount,contractor_signed_at,homeowner_signed_at,contract_version,created_at,updated_at'
        )
        .or(`contractor_id.eq.${userId},homeowner_id.eq.${userId}`),
    contractor_subscriptions: () =>
      db
        .from('contractor_subscriptions')
        .select(SUBSCRIPTION_FIELDS)
        .eq('contractor_id', userId),
    homeowner_subscriptions: () =>
      db
        .from('homeowner_subscriptions')
        .select(SUBSCRIPTION_FIELDS)
        .eq('homeowner_id', userId),
    property_contacts: () =>
      db
        .from('property_contacts')
        .select('id,property_id,contact_role,is_active,created_at,updated_at')
        .eq('owner_id', userId),
    building_assessments: () =>
      serverSupabase
        .from('building_assessments')
        .select('id,validation_status,created_at,updated_at')
        .eq('user_id', userId),
    dsr_requests: () =>
      serverSupabase
        .from('dsr_requests')
        .select('id,request_type,status,requested_at,completed_at')
        .eq('user_id', userId),
    user_preferences: () =>
      serverSupabase
        .from('user_preferences')
        .select('id,gdpr_preferences,updated_at')
        .eq('user_id', userId),
    user_notification_preferences: () =>
      serverSupabase
        .from('user_notification_preferences')
        .select(
          'id:user_id,push_enabled,email_enabled,in_app_enabled,sms_enabled,disabled_types,quiet_hours_start,quiet_hours_end,timezone,updated_at'
        )
        .eq('user_id', userId),
    email_preferences: () =>
      serverSupabase
        .from('email_preferences')
        .select(
          'id,marketing,bid_notifications,job_updates,payment_notifications,message_notifications,system_notifications,unsubscribed_all,updated_at'
        )
        .eq('user_id', userId),
  };
  const data: Record<string, Record<string, unknown>[]> = {};
  const entries = Object.entries(sections);
  for (let i = 0; i < entries.length; i += 4) {
    await Promise.all(
      entries.slice(i, i + 4).map(async ([name, query]) => {
        const page = await readExportRows(
          query,
          100_000,
          name === 'user_notification_preferences' ? 'user_id' : 'id'
        );
        if (page.error || !page.data)
          throw new Error('Export section unavailable');
        data[name] = page.data;
      })
    );
  }
  return { profile: profile.data, data };
}
