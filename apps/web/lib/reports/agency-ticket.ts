import { z } from 'zod';
import { logger } from '@mintenance/shared';
import { serverSupabase } from '@/lib/api/supabaseServer';
import type { QueuedNotificationRow } from '@/lib/services/notifications/NotificationQueueRetry';

const uuid = z.string().uuid();

// A portfolio membership alone never grants access to the private report.
export async function getTenantReportLink(
  userId: string,
  ticket: { id: string; org_id: string; property_id: string }
): Promise<string | null> {
  const args = {
    p_actor: userId,
    p_ticket: ticket.id,
    p_org: ticket.org_id,
    p_property: ticket.property_id,
  };
  if (!Object.values(args).every((id) => uuid.safeParse(id).success))
    return null;
  try {
    const { data, error } = await serverSupabase.rpc(
      'agency_tenant_report_source',
      args
    );
    if (error) throw error;
    const report = uuid.safeParse(data);
    return report.success ? `/maintenance/reports/${report.data}` : null;
  } catch {
    // Keep the non-sensitive ticket readable during a migration or outage.
    logger.warn('Private tenant report link unavailable', {
      service: 'agency-ticket',
    });
    return null;
  }
}

export async function shouldDeliverAgencyUpdate(
  row: QueuedNotificationRow
): Promise<boolean> {
  const meta = row.metadata;
  if (!meta || meta._agency_report_update === undefined) return true;
  const message = uuid.safeParse(meta._agency_report_update);
  if (
    !message.success ||
    !uuid.safeParse(row.user_id).success ||
    row.status !== 'pending' ||
    row.notification_type !== 'tenant_report' ||
    row.action_url != null ||
    meta._in_app_only !== true
  )
    return false;
  const { data, error } = await serverSupabase.rpc(
    'agency_tenant_update_current',
    {
      p_message: message.data,
      p_user: row.user_id,
    }
  );
  if (error) throw new Error('agency_report_recipient_check_failed');
  return data === true;
}
