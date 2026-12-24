-- Policy checks still govern participant reads. No unauthenticated client
-- needs access to the contract or escrow relations.
SET LOCAL lock_timeout = '3s';
-- The three history tables reference escrow_transactions in their policies.
-- Approval, verification and logging use the server client.
REVOKE ALL ON public.escrow_transactions, public.contracts,
  public.escrow_photo_verification, public.escrow_release_status_log,
  public.homeowner_approval_history FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.escrow_transactions, public.contracts,
  public.escrow_photo_verification, public.escrow_release_status_log,
  public.homeowner_approval_history FROM authenticated;

-- No policies depend on the legacy job helper. The group removal policy
-- runs as authenticated. Leave all helpers used by PUBLIC policies intact.
REVOKE EXECUTE ON FUNCTION public.is_job_participant(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_group_admin(uuid,uuid) FROM PUBLIC, anon;

-- Some restores predate the duplicate cleanup in 20261022135742. Leave
-- other definitions alone. Require two valid indexes on the same column.
DO $repair$
BEGIN
  IF (
    SELECT count(*) = 2
    FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
    WHERE i.indrelid='public.service_areas'::regclass
      AND c.relname IN ('idx_service_areas_center', 'idx_service_areas_center_gist')
      AND i.indisvalid AND i.indisready AND NOT i.indisunique
      AND NOT i.indisexclusion AND NOT i.indisclustered AND NOT i.indisreplident
      AND c.reloptions IS NULL AND c.reltablespace=0
      AND pg_catalog.pg_get_indexdef(i.indexrelid) =
        'CREATE INDEX ' || c.relname || ' ON public.service_areas USING gist (center)'
  ) THEN
    DROP INDEX public.idx_service_areas_center_gist;
  END IF;
END $repair$;
