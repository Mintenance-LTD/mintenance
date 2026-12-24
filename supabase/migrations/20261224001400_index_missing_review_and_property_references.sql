-- Small tables on staging. Abort on lock contention instead of blocking writes.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '40s';

CREATE INDEX IF NOT EXISTS idx_agency_dispatch_assignments_ticket_id_version
  ON public.agency_dispatch_assignments (ticket_id, version);
CREATE INDEX IF NOT EXISTS idx_agency_landlord_property_allocations_property_id
  ON public.agency_landlord_property_allocations (property_id);
CREATE INDEX IF NOT EXISTS idx_agency_landlords_backup_manager_id
  ON public.agency_landlords (backup_manager_id);
CREATE INDEX IF NOT EXISTS idx_agency_landlords_primary_manager_id
  ON public.agency_landlords (primary_manager_id);
CREATE INDEX IF NOT EXISTS idx_dispute_nonfinancial_closures_closed_by
  ON public.dispute_nonfinancial_closures (closed_by);
CREATE INDEX IF NOT EXISTS idx_escrow_transactions_evidence_review_ticket_id
  ON public.escrow_transactions (evidence_review_ticket_id);
CREATE INDEX IF NOT EXISTS idx_legacy_rework_recoveries_contractor_id
  ON public.legacy_rework_recoveries (contractor_id);
CREATE INDEX IF NOT EXISTS idx_legacy_rework_recoveries_escrow_id
  ON public.legacy_rework_recoveries (escrow_id);
CREATE INDEX IF NOT EXISTS idx_property_action_followups_completion_by
  ON public.property_action_followups (completion_by);
CREATE INDEX IF NOT EXISTS idx_property_compliance_applicability_updated_by
  ON public.property_compliance_applicability (updated_by);
CREATE INDEX IF NOT EXISTS idx_property_document_files_archived_by
  ON public.property_document_files (archived_by);
CREATE INDEX IF NOT EXISTS idx_property_inspection_reports_corrects_report_id_property_id
  ON public.property_inspection_reports (corrects_report_id, property_id);
