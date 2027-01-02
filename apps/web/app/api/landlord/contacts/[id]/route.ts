import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';
import { getPropertyForManagement } from '@/lib/services/property-team/property-management-access';
import { requireLandlordPlan } from '@/lib/services/property-team/property-plan';

/**
 * /api/landlord/contacts/[id]
 *
 * 2026-05-24 audit-30 P2: the per-contact mutation surface that was
 * missing — the list route at /api/landlord/contacts only exported
 * GET + POST, so the contacts UI could add contacts but couldn't
 * correct a typo, swap a wrong phone, deactivate a stale keyholder,
 * or remove a tenant who'd moved on. Both PATCH and DELETE are owner-
 * scoped via the existing property_contacts RLS policy
 * (`owner_id = auth.uid()` for non-admins; admins read), and we also
 * guard server-side here so a service-role-mode failure doesn't
 * silently widen access.
 */

const VALID_ROLES = [
  'tenant',
  'keyholder',
  'emergency_contact',
  'managing_agent',
] as const;

type ContactRole = (typeof VALID_ROLES)[number];

interface PatchBody {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  contact_role?: unknown;
  unit_label?: unknown;
  notes?: unknown;
  move_in_date?: unknown;
  lease_end_date?: unknown;
  is_active?: unknown;
}

const isoDate = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  return trimmed;
};

const trimOrNull = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length === 0 ? null : t;
};

export const PATCH = withApiHandler(
  { roles: ['homeowner', 'admin'] },
  async (req, { user, params }) => {
    const contactId = params.id;
    const body = (await req.json()) as PatchBody;

    // 2026-05-26 audit-61 P1: route through PropertyTeamService so
    // managers/team-admins on the property can edit contacts they
    // didn't create (audit-37 anchors owner_id to the property
    // owner, so historically only that owner / platform-admin could
    // PATCH). Pull property_id too so we can call authorize().
    const { data: existing, error: fetchError } = await serverSupabase
      .from('property_contacts')
      .select(
        'id, owner_id, property_id, contact_role, email, phone, is_active'
      )
      .eq('id', contactId)
      .single();

    if (fetchError || !existing) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 });
    }

    if (user.role !== 'admin') {
      const { authorized } = existing.property_id
        ? await PropertyTeamService.authorize(
            user.id,
            existing.property_id as string,
            'manage_contacts'
          )
        : { authorized: existing.owner_id === user.id };
      if (!authorized) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const updates: Record<string, unknown> = {};
    if (body.name !== undefined) {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (name.length === 0) {
        return NextResponse.json(
          { error: 'name cannot be empty' },
          { status: 400 }
        );
      }
      updates.name = name;
    }
    if (body.email !== undefined) updates.email = trimOrNull(body.email);
    if (body.phone !== undefined) updates.phone = trimOrNull(body.phone);
    if (body.unit_label !== undefined)
      updates.unit_label = trimOrNull(body.unit_label);
    if (body.notes !== undefined) updates.notes = trimOrNull(body.notes);
    if (body.move_in_date !== undefined)
      updates.move_in_date = isoDate(body.move_in_date);
    if (body.lease_end_date !== undefined)
      updates.lease_end_date = isoDate(body.lease_end_date);
    if (body.contact_role !== undefined) {
      const role = body.contact_role;
      if (
        typeof role !== 'string' ||
        !VALID_ROLES.includes(role as ContactRole)
      ) {
        return NextResponse.json(
          { error: 'contact_role must be one of: ' + VALID_ROLES.join(', ') },
          { status: 400 }
        );
      }
      updates.contact_role = role;
    }
    if (body.is_active !== undefined) {
      if (typeof body.is_active !== 'boolean') {
        return NextResponse.json(
          { error: 'is_active must be a boolean' },
          { status: 400 }
        );
      }
      updates.is_active = body.is_active;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: 'No updatable fields provided' },
        { status: 400 }
      );
    }

    const next = { ...existing, ...updates };
    if (
      next.is_active !== false &&
      next.contact_role === 'emergency_contact' &&
      !trimOrNull(next.email) &&
      !trimOrNull(next.phone)
    ) {
      return NextResponse.json(
        {
          error:
            'Add a phone number or email address for an emergency contact.',
        },
        { status: 400 }
      );
    }

    // Keep emergency contacts and deactivation available after a downgrade.
    const deactivating =
      updates.is_active === false && Object.keys(updates).length === 1;
    if (!deactivating && next.contact_role !== 'emergency_contact') {
      const ownerId = existing.property_id
        ? (
            await getPropertyForManagement(
              user,
              existing.property_id,
              'manage_contacts'
            )
          ).owner_id
        : existing.owner_id;
      await requireLandlordPlan(ownerId, user.role);
    }

    const { data: contact, error } = await serverSupabase
      .from('property_contacts')
      .update(updates)
      .eq('id', contactId)
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { error: 'Failed to update contact' },
        { status: 500 }
      );
    }

    return NextResponse.json({ contact });
  }
);

export const DELETE = withApiHandler(
  { roles: ['homeowner', 'admin'] },
  async (_req, { user, params }) => {
    const contactId = params.id;

    // 2026-05-26 audit-61 P1: same authorize() gate as PATCH so
    // property-team managers can delete contacts they manage.
    const { data: existing, error: fetchError } = await serverSupabase
      .from('property_contacts')
      .select('id, owner_id, property_id')
      .eq('id', contactId)
      .single();

    if (fetchError || !existing) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 });
    }

    if (user.role !== 'admin') {
      const { authorized } = await PropertyTeamService.authorize(
        user.id,
        existing.property_id as string,
        'manage_contacts'
      );
      if (!authorized) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const { error } = await serverSupabase
      .from('property_contacts')
      .delete()
      .eq('id', contactId);

    if (error) {
      return NextResponse.json(
        { error: 'Failed to delete contact' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  }
);
