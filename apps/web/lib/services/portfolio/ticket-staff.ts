import { serverSupabase } from '@/lib/api/supabaseServer';

const roles = ['owner', 'manager', 'maintenance_coordinator'] as const;
type StaffRole = (typeof roles)[number];
export interface TicketStaff {
  id: string;
  name: string;
  role: StaffRole;
}

export function isTicketStaffRole(role: string | null): role is StaffRole {
  return roles.some((eligible) => eligible === role);
}

// Only call after authorising the viewer for this specific workspace.
// The general members endpoint also includes contact details and invitations.
export async function listTicketStaff(orgId: string): Promise<TicketStaff[]> {
  const { data: members, error } = await serverSupabase
    .from('organization_memberships')
    .select('user_id, org_role')
    .eq('org_id', orgId)
    .eq('status', 'active')
    .in('org_role', [...roles]);
  if (error) throw error;
  const byId = new Map<string, StaffRole>();
  for (const member of members ?? []) {
    if (isTicketStaffRole(member.org_role))
      byId.set(member.user_id, member.org_role);
  }
  if (!byId.size) return [];

  const { data: people, error: profileError } = await serverSupabase
    .from('profiles')
    .select('id, first_name, last_name')
    .in('id', [...byId.keys()])
    .eq('role', 'homeowner')
    .is('deleted_at', null);
  if (profileError) throw profileError;
  const staff: TicketStaff[] = [];
  for (const person of people ?? []) {
    const role = byId.get(person.id);
    if (!role) continue;
    const name = [person.first_name, person.last_name]
      .filter(Boolean)
      .join(' ')
      .trim();
    staff.push({ id: person.id, name: name || 'Team member', role });
  }
  // Give people with matching names distinct labels without exposing email.
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of staff) {
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  for (const person of staff) {
    if (duplicates.has(person.name)) person.name += ' · ' + person.id.slice(-6);
  }
  return staff.sort((a, b) => a.name.localeCompare(b.name));
}
