/**
 * Timestamp column additions regenerated from isolated PostgreSQL migration checks
 * on 2026-11-14 (20261114222000_job_event_timestamps). Other live column lists unchanged.
 * GENERATED schema snapshot — DO NOT hand-edit column lists.
 *
 * Column names for the tables referenced by EMBEDDED Supabase selects
 * (`alias:table!fk(col,col)`). Used by supabase-select-schema.test.ts to
 * fail the build when a select names a column that does not exist.
 *
 * Why this exists: PostgREST rejects the ENTIRE select when one embedded
 * column is unknown, so a single typo takes down a whole endpoint rather
 * than degrading one field. That shipped to production twice:
 *   - jobs → `properties!property_id(id,address_line1,city)`: properties
 *     has `address`, not `address_line1`. Every job list on web and mobile
 *     returned "Database operation failed" / 0 jobs while the DB held 21.
 *   - profiles → `date_of_birth,address_line1,address_line2,postal_code`
 *     in DBSCheckService: none of those columns exist.
 * Neither was caught because the unit tests mock the Supabase client, so
 * select strings are never executed against a real schema.
 *
 * Generated from the LIVE schema (project ukrjudtlvapiajkjbcrd) on
 * 2026-08-30 via the linked Supabase schema. Contracts refreshed from staging
 * pzothyoipifjwnypzcuv on 2026-11-03 after the consent migrations. REGENERATE after any migration that
 * touches these tables:
 *
 *   SELECT table_name, string_agg(column_name, ',' ORDER BY column_name)
 *   FROM information_schema.columns
 *   WHERE table_schema='public' AND table_name IN (...)
 *   GROUP BY table_name ORDER BY table_name;
 *
 * If the test reports an unknown TABLE, add it here from the same query —
 * do not delete the assertion.
 */

export const DB_SCHEMA_SNAPSHOT: Readonly<Record<string, readonly string[]>> = {
  // Generated from staging metadata after 20261125142028_admin_work_queues.
  admin_communication_delivery_log:
    'attempts,case_reference,channel,completed_at,created_at,dispute_reference,id,job_reference,last_checked_at,last_error,provider_id,recipient_email,recipient_id,status,subject'.split(
      ','
    ),
  admin_evidence_review_queue:
    'archived_at,id,kind,legal_hold,reason,review_due_at,revision,title'.split(
      ','
    ),
  admin_verification_queue:
    'admin_verified,background_check_status,business_address,business_details_submitted,business_submitted,city,company_name,created_at,email,first_name,id,identity_submitted,insurance_expiry_date,last_name,latest_evidence_at,license_number,mobile_credential_submitted,mobile_review_requested,phone,queue_status,rating,role,skills,total_jobs_completed,updated_at'.split(
      ','
    ),
  dispute_escrow_links: 'created_at,dispute_id,escrow_id'.split(','),
  // Generated from isolated readiness migrations on 2026-10-04.
  profile_directory:
    'admin_verified,avatar_url,bio,city,company_name,country,created_at,first_name,hourly_rate,id,is_available,last_name,latitude,longitude,portfolio_images,profile_image_url,rating,role,skills,total_jobs_completed,verified,years_experience'.split(
      ','
    ),
  appointments:
    'appointment_date,cancellation_reason,cancelled_at,client_email,client_id,client_response,client_response_at,client_name,client_phone,completed_at,contractor_id,created_at,description,duration_minutes,end_time,id,job_id,location_address,location_type,notes,reminder_sent,reminder_sent_at,start_time,status,title,updated_at,video_call_url'.split(
      ','
    ),
  bids: 'accepted_at,amount,bid_to_budget_ratio,competitiveness_score,contractor_id,created_at,description,estimated_duration_days,expires_at,has_itemization,id,itemization_quality_score,job_id,labor_breakdown,line_items,materials_breakdown,materials_included,message,other_costs_breakdown,pricing_recommendation_id,proposed_start_date,quote_id,rejection_reason,status,suggested_price_range,tax_rate,terms,updated_at,warranty_months,was_price_recommended,within_typical_range'.split(
    ','
  ),
  contracts:
    'sent_at,agreement_formed_at,cancellation_deadline,cancellation_information_provided_at,cancellation_requested_at,amount,contract_version,contractor_company_name,contractor_id,contractor_license_registration,contractor_license_type,contractor_signed_at,created_at,description,end_date,homeowner_id,homeowner_signed_at,id,job_id,notes,quote_id,start_date,status,terms,title,updated_at'.split(
      ','
    ),
  notifications:
    'action_url,created_at,delivered_at,email_sent,id,message,metadata,priority,push_sent,read,title,type,updated_at,user_id'.split(
      ','
    ),
  // Generated from staging information_schema.columns on 2026-12-27.
  contractor_locations:
    'accuracy,altitude,context,contractor_id,created_at,device_info,eta_minutes,geohash,heading,id,is_active,is_sharing_location,job_id,latitude,location_timestamp,longitude,meeting_id,metadata,speed,updated_at'.split(
      ','
    ),
  contractor_quotes:
    'accepted_at,client_address,client_email,client_name,client_phone,contractor_id,created_at,description,id,job_id,line_items,notes,quote_date,quote_number,sent_at,status,subtotal,tax_amount,tax_rate,template_id,terms,title,total_amount,updated_at,valid_until,viewed_at'.split(
      ','
    ),
  // Generated from the production schema on 2026-11-23.
  disputes:
    'against,created_at,description,id,job_id,raised_by,reason,resolution,resolved_at,status,updated_at'.split(
      ','
    ),
  escrow_transactions:
    'approval_actor_id,approval_source,approved_completed_at,evidence_review_ticket_id,admin_approved_at,admin_hold_at,admin_hold_by,admin_hold_reason,admin_hold_status,amount,auto_approval_date,auto_release_date,auto_release_enabled,before_after_comparison_score,contractor_payout,cooling_off_ends_at,created_at,currency,description,dispute_priority,dispute_window_ends_at,escalation_level,fee_hold_reason,fee_transfer_id,fee_transfer_status,fee_transferred_at,funded_at,geolocation_verified,homeowner_approval,homeowner_approval_at,homeowner_inspection_at,homeowner_inspection_completed,id,job_id,mediation_completed_at,mediation_mediator_id,mediation_outcome,mediation_requested,mediation_requested_at,mediation_requested_by,mediation_scheduled_at,mediation_status,metadata,payee_id,payer_id,payment_intent_id,payment_type,photo_quality_passed,photo_verification_score,photo_verification_status,platform_fee,reconciliation_id,refunded_at,release_blocked_reason,release_reason,released_at,risk_hold_extended,risk_hold_reason,sla_deadline,status,stripe_charge_id,stripe_checkout_session_id,stripe_processing_fee,timestamp_verified,transfer_attempted_at,transfer_id,trust_score,updated_at'.split(
      ','
    ),
  // Regenerated the jobs list from staging information_schema.columns on 2026-12-18.
  jobs: 'access_info,archived_at,assigned_at,budget,budget_max,budget_min,cancelled_at,category,city,completed_at,completion_confirmed_at,completion_confirmed_by_homeowner,contractor_id,created_at,deleted_at,description,embedding,embedding_model,embedding_updated_at,end_date,flexible_timeline,homeowner_id,id,image_analysis_metadata,is_rental_property,latitude,location,location_point,longitude,payer_user_id,payment_status,photos,postcode,priority,property_id,require_itemized_bids,required_skills,requirements,scheduled_duration_hours,scheduled_end_date,scheduled_start_date,serious_buyer_score,show_budget_to_contractors,start_date,started_at,status,subcategory,tenancy_metadata,title,updated_at,urgency'.split(
    ','
  ),
  profiles:
    'activated_at,address,admin_verified,avatar_url,background_check_completed_at,background_check_id,background_check_provider,background_check_result,background_check_status,bio,business_address,city,company_name,country,cover_photo_url,created_at,date_of_birth_encrypted,dbs_expiry,deleted_at,email,first_name,hourly_rate,id,insurance_expiry,insurance_expiry_date,intro_swiper_dismissed_at,is_available,is_visible_on_map,last_name,latitude,license_expiry,license_number,license_type,location,longitude,mfa_enabled,mfa_enrolled_at,mfa_method,notification_preferences,onboarding_completed,onboarding_completed_at,phone,phone_verified,phone_verified_at,portfolio_images,postcode,profile_image_url,profile_photo_is_selfie,rating,role,settings,skills,stripe_charges_enabled,stripe_connect_account_id,stripe_customer_id,stripe_details_submitted,stripe_onboarding_completed_at,stripe_payouts_enabled,stripe_requirements_pending,stripe_transfers_active,subscription_status,tokens_revoked_at,total_jobs_completed,totp_secret,totp_secret_needs_rotation,trial_ends_at,trial_started_at,updated_at,verification_status,verified,years_experience'.split(
      ','
    ),
  // Refreshed from production columns plus the 20261123141053 migration in disposable PostgreSQL.
  properties:
    'access_mode,access_notes,address,bathrooms,bedrooms,city,consumer_unit_location,country,created_at,gas_isolator_location,id,is_primary,key_safe_code,latitude,longitude,org_id,owner_id,photos,postcode,property_name,property_type,square_footage,stopcock_location,tenant_emergency_phone,updated_at,year_built'.split(
      ','
    ),
  reviews:
    'comment,created_at,id,job_id,rating,response,response_at,response_blocked_by_admin,response_published_at,reviewee_id,reviewer_id,would_recommend'.split(
      ','
    ),
} as const;
