import { z } from 'zod';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import type { AgencySpace } from './agencyWorkspace';

const common = {
  orgId: z.string().uuid(),
  month: z.string().regex(/^(?:19|20)\d{2}-(0[1-9]|1[0-2])$/),
};
const home = { propertyId: z.string().uuid(), property: z.string() };
const count = z.number().int().nonnegative();
const report = z.discriminatedUnion('section', [
  z.object({
    ...common,
    section: z.literal('certificates'),
    rows: z.array(
      z.object({
        ...home,
        room: z.string().nullable(),
        kind: z.string().nullable(),
        expiry: z.iso.date().nullable(),
      })
    ),
  }),
  z.object({
    ...common,
    section: z.literal('spending'),
    rows: z.array(
      z.object({
        ...home,
        landlordId: z.string().uuid().nullable(),
        landlord: z.string().nullable(),
        repairs: count,
        invoiced: z.number().int(),
        paid: z.number().int(),
      })
    ),
  }),
  z.object({
    ...common,
    section: z.literal('contractors'),
    rows: z.array(
      z.object({
        name: z.string(),
        sent: count,
        accepted: count,
        completed: count,
        minutes: count.nullable(),
      })
    ),
  }),
]);
export type AgencyReport = z.infer<typeof report>;
export type ReportSection = AgencyReport['section'];

export function canReadReport(workspace: AgencySpace, section: ReportSection) {
  return (
    workspace.covered &&
    (workspace.role === 'owner' ||
      workspace.role === 'manager' ||
      (workspace.role === 'maintenance_coordinator' &&
        section === 'certificates'))
  );
}

export async function readReport(
  workspace: AgencySpace,
  section: ReportSection,
  month: string,
  signal: AbortSignal
) {
  if (
    !canReadReport(workspace, section) ||
    !common.month.safeParse(month).success
  )
    throw new Error('Report unavailable');
  const data = await mobileApiClient.get<unknown>(
    '/api/portfolio/operations?orgId=' +
      encodeURIComponent(workspace.id) +
      '&section=' +
      section +
      '&month=' +
      month,
    { signal, retries: 0 }
  );
  const parsed = report.safeParse(data);
  if (
    !parsed.success ||
    parsed.data.orgId !== workspace.id ||
    parsed.data.section !== section ||
    parsed.data.month !== month
  )
    throw new Error('Invalid report response');
  return parsed.data;
}

export function londonDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  return ['year', 'month', 'day']
    .map((field) => parts.find((part) => part.type === field)?.value)
    .join('-');
}

export function shiftMonth(month: string, by: -1 | 1) {
  const date = new Date(month + '-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
}

export function certificateStatus(expiry: string | null, today: string) {
  if (!expiry) return 'Check records';
  const days = (Date.parse(expiry) - Date.parse(today)) / 86400000;
  if (days < 0) return 'Expired';
  if (days <= 30) return 'Due within 30 days';
  return days <= 90 ? 'Due in 31–90 days' : 'Later';
}
