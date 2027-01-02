import { serverSupabase } from '@/lib/api/supabaseServer';
import { hasAgencyAccess } from '@/lib/subscription/agency-access';
import { readDocumentBranding } from '@/lib/services/property-team/document-branding';

// Optional decoration must never interrupt the reporting or emergency flow.
export async function tenantPortalBrand(
  orgId?: string | null,
  ownerId?: string,
  linkOwner?: string
) {
  if (!orgId || !ownerId || ownerId !== linkOwner) return undefined;
  try {
    const { data, error } = await serverSupabase
      .from('organization_document_branding')
      .select(
        'display_name,accent_colour,logo_base64,organizations!inner(created_by)'
      )
      .eq('org_id', orgId)
      .eq('organizations.created_by', ownerId)
      .eq('tenant_portal_enabled', true)
      .maybeSingle();
    if (error || !data || !(await hasAgencyAccess(ownerId, { orgId })))
      return undefined;
    return (
      readDocumentBranding({
        displayName: data.display_name,
        accentColour: data.accent_colour,
        logoBase64: data.logo_base64,
      }) ?? undefined
    );
  } catch {
    return undefined;
  }
}
