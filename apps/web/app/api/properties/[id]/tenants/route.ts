import {
  contactSaveId,
  recoverContactSave,
} from '@/lib/services/property-team/contact-save-recovery';
import { z } from 'zod';
import { getPropertyForManagement } from '@/lib/services/property-team/property-management-access';
import { requireLandlordPlan } from '@/lib/services/property-team/property-plan';
import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { EmailService } from '@/lib/email-service';
import { deliverTenantInvitation } from '@/lib/services/notifications/tenant-invitation-delivery';
import { NotificationService } from '@/lib/services/notifications/NotificationService';
import { logger } from '@mintenance/shared';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';

/**
 * GET /api/properties/[id]/tenants
 * List all tenants for a property (owner or linked tenant can view)
 */
export const GET = withApiHandler(
  { csrf: false },
  async (_req, { user, params }) => {
    const propertyId = params.id;

    // Check ownership or tenant linkage
    const { data: property } = await serverSupabase
      .from('properties')
      .select('id, owner_id')
      .eq('id', propertyId)
      .single();

    if (!property) {
      return NextResponse.json(
        { error: 'Property not found' },
        { status: 404 }
      );
    }

    // 2026-05-26 audit-61 P1: previously only the property owner +
    // platform admin saw the full tenant list; property-team
    // managers got 404 even though the mobile UI promised them
    // "Manage tenants". Honour PropertyTeamService.authorize
    // ('manage_contacts') alongside the owner / linked-tenant
    // branches so manager + team-admin see everything, while a
    // linked tenant still gets only their own row.
    const isPlatformAdmin = user.role === 'admin';
    const isOwner = property.owner_id === user.id;
    const { authorized: isPropertyManager } =
      !isOwner && !isPlatformAdmin
        ? await PropertyTeamService.authorize(
            user.id,
            propertyId,
            'manage_contacts'
          )
        : { authorized: false };
    const isPrivilegedReader = isOwner || isPlatformAdmin || isPropertyManager;

    const { data: tenantLink } = !isPrivilegedReader
      ? await serverSupabase
          .from('property_tenants')
          .select('id')
          .eq('property_id', propertyId)
          .eq('user_id', user.id)
          .eq('is_active', true)
          .maybeSingle()
      : { data: null };

    if (!isPrivilegedReader && !tenantLink) {
      return NextResponse.json(
        { error: 'Property not found' },
        { status: 404 }
      );
    }

    let tenantQuery = serverSupabase
      .from('property_tenants')
      .select(
        'id, name, email, phone, lease_start, lease_end, notes, is_active, invitation_sent_at, invitation_accepted_at, user_id, created_at'
      )
      .eq('property_id', propertyId);

    if (!isPrivilegedReader) {
      tenantQuery = tenantQuery.eq('user_id', user.id);
    }

    const { data: tenants, error } = await tenantQuery.order('created_at', {
      ascending: false,
    });

    if (error) {
      return NextResponse.json(
        { error: 'Failed to fetch tenants' },
        { status: 500 }
      );
    }

    return NextResponse.json({ tenants: tenants || [] });
  }
);

/**
 * POST /api/properties/[id]/tenants
 * Add a tenant and optionally send an email invitation
 */
export const POST = withApiHandler(
  { roles: ['homeowner', 'admin'] },
  async (req, { user, params }) => {
    const propertyId = params.id;
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(200),
        operationId: z.string().uuid().optional(),
        email: z
          .union([z.string().trim().email().max(254), z.literal('')])
          .optional(),
        phone: z.string().trim().max(50).optional(),
        lease_start: z.union([z.string().date(), z.literal('')]).optional(),
        lease_end: z.union([z.string().date(), z.literal('')]).optional(),
        notes: z.string().trim().max(5000).optional(),
      })
      .refine(
        (value) =>
          !value.lease_start ||
          !value.lease_end ||
          value.lease_end >= value.lease_start,
        { message: 'Lease end must be on or after lease start' }
      )
      .safeParse(await req.json());
    if (!parsed.success)
      return NextResponse.json(
        { error: 'Check the contact details and lease dates' },
        { status: 400 }
      );
    const body = parsed.data;

    // Verify ownership.
    const { data: property } = await serverSupabase
      .from('properties')
      .select('id, owner_id, address, name:property_name')
      .eq('id', propertyId)
      .maybeSingle();

    if (!property) {
      return NextResponse.json(
        { error: 'Property not found' },
        { status: 404 }
      );
    }

    if (user.role !== 'admin') {
      const { authorized } = await PropertyTeamService.authorize(
        user.id,
        propertyId,
        'manage_contacts'
      );
      if (!authorized) {
        return NextResponse.json(
          { error: 'Property not found' },
          { status: 404 }
        );
      }
    }

    const { name, email, phone, lease_start, lease_end, notes } = body;
    const saveId = body.operationId
      ? contactSaveId(user.id, propertyId, body.operationId)
      : undefined;
    const recovered = await recoverContactSave(saveId, propertyId, body);
    if (recovered) return recovered;
    await requireLandlordPlan(property.owner_id, user.role);

    if (!name) {
      return NextResponse.json({ error: 'name is required' }, { status: 400 });
    }

    // Normalize email once so every downstream branch agrees on casing.
    const normalizedEmail: string | null =
      typeof email === 'string' && email.trim()
        ? email.toLowerCase().trim()
        : null;

    // Check if tenant with same email already exists for this property
    if (normalizedEmail) {
      const { data: existing } = await serverSupabase
        .from('property_tenants')
        .select('id')
        .eq('property_id', propertyId)
        .eq('email', normalizedEmail)
        .eq('is_active', true)
        .maybeSingle();

      if (existing) {
        return NextResponse.json(
          {
            error: 'A tenant with this email already exists for this property',
          },
          { status: 409 }
        );
      }

      // Check if tenant already has a Mintenance account
      const { data: existingUser } = await serverSupabase
        .from('profiles')
        .select('id')
        .eq('email', normalizedEmail)
        .maybeSingle();

      // Editable profile email is only a candidate lookup, never identity proof.
      const verified = existingUser
        ? await serverSupabase.auth.admin.getUserById(existingUser.id)
        : null;
      const verifiedUser = verified?.data.user;
      if (
        existingUser &&
        !verified?.error &&
        verifiedUser?.email_confirmed_at &&
        verifiedUser.email?.trim().toLowerCase() === normalizedEmail
      ) {
        const { data: tenant, error } = await serverSupabase
          .from('property_tenants')
          .insert({
            ...(saveId ? { id: saveId } : {}),
            property_id: propertyId,
            name,
            email: normalizedEmail,
            phone: phone || null,
            lease_start: lease_start || null,
            lease_end: lease_end || null,
            notes: notes || null,
            user_id: existingUser.id,
            invitation_accepted_at: new Date().toISOString(),
            is_active: true,
          })
          .select()
          .single();

        if (error?.code === '23505' && saveId) {
          const replay = await recoverContactSave(saveId, propertyId, body);
          if (replay) return replay;
        }
        if (error?.code === '23505')
          return NextResponse.json(
            {
              error:
                'An active contact with this email already exists for this property',
            },
            { status: 409 }
          );
        if (error) {
          logger.error('Failed to create tenant', { error });
          return NextResponse.json(
            { error: 'Failed to create tenant' },
            { status: 500 }
          );
        }

        // Notify the existing user. Previous direct insert used a
        // `data` column that doesn't exist — PostgREST rejected the
        // INSERT, so tenants were never told their access was granted.
        // 2026-05-21 Mint Editorial voice.
        await NotificationService.createNotification({
          userId: existingUser.id,
          type: 'tenant_linked',
          title: `You're on the tenants list at ${property.address || property.name || 'a property'}`,
          message: `Anything need fixing? Open the property and post a job — the landlord pays.`,
          actionUrl: `/properties/${propertyId}`,
          metadata: { property_id: propertyId },
        }).catch(() =>
          logger.warn('Tenant saved; notification unavailable', {
            tenantId: tenant.id,
          })
        );

        return NextResponse.json({ tenant, linked: true }, { status: 201 });
      }
    }

    // Create tenant record with invitation token
    const { data: tenant, error } = await serverSupabase
      .from('property_tenants')
      .insert({
        ...(saveId ? { id: saveId } : {}),
        property_id: propertyId,
        name,
        email: normalizedEmail,
        phone: phone || null,
        lease_start: lease_start || null,
        lease_end: lease_end || null,
        notes: notes || null,
        is_active: true,
      })
      .select()
      .single();

    if (error?.code === '23505' && saveId) {
      const replay = await recoverContactSave(saveId, propertyId, body);
      if (replay) return replay;
    }
    if (error?.code === '23505')
      return NextResponse.json(
        {
          error:
            'An active contact with this email already exists for this property',
        },
        { status: 409 }
      );
    if (error) {
      logger.error('Failed to create tenant', { error });
      return NextResponse.json(
        { error: 'Failed to create tenant' },
        { status: 500 }
      );
    }

    // Saving the contact succeeds independently of email-provider availability.
    let invitationSent = false;
    if (normalizedEmail && tenant?.invitation_token) {
      try {
        const baseUrl =
          process.env.NEXT_PUBLIC_APP_URL || 'https://mintenance.co.uk';
        const delivery = await deliverTenantInvitation(
          tenant.id,
          propertyId,
          () =>
            EmailService.sendTenantInviteEmail(normalizedEmail, {
              tenantName: name,
              propertyAddress:
                property.address || property.name || 'your property',
              landlordName: 'Your property manager',
              inviteUrl: `${baseUrl}/register/invitation?token=${encodeURIComponent(tenant.invitation_token)}`,
            })
        );
        invitationSent = delivery.sent;
      } catch {
        logger.warn('Tenant saved; invitation delivery unavailable', {
          tenantId: tenant.id,
        });
      }
    }
    return NextResponse.json(
      {
        tenant,
        invitation_sent: invitationSent,
        invitation_status: !normalizedEmail
          ? 'not_requested'
          : invitationSent
            ? 'sent'
            : 'unconfirmed',
      },
      { status: 201 }
    );
  }
);

/**
 * DELETE /api/properties/[id]/tenants?tenantId=xxx
 * Remove a tenant from a property
 */
export const DELETE = withApiHandler(
  { roles: ['homeowner', 'admin'] },
  async (req, { user, params }) => {
    const propertyId = params.id;
    const { searchParams } = new URL(req.url);
    const tenantId = searchParams.get('tenantId');

    if (!z.string().uuid().safeParse(tenantId).success) {
      return NextResponse.json(
        { error: 'tenantId is required' },
        { status: 400 }
      );
    }

    const { data: property } = await serverSupabase
      .from('properties')
      .select('id, owner_id')
      .eq('id', propertyId)
      .single();

    if (!property) {
      return NextResponse.json(
        { error: 'Property not found' },
        { status: 404 }
      );
    }

    // 2026-05-26 audit-61 P1: same manage_contacts gate as POST so
    // managers/team-admins can remove tenants. Without this, the
    // mobile TenantContacts "remove" button just 404'd from manager
    // accounts.
    if (user.role !== 'admin') {
      const { authorized } = await PropertyTeamService.authorize(
        user.id,
        propertyId,
        'manage_contacts'
      );
      if (!authorized) {
        return NextResponse.json(
          { error: 'Property not found' },
          { status: 404 }
        );
      }
    }

    const { data: removed, error } = await serverSupabase
      .from('property_tenants')
      .delete()
      .eq('id', tenantId)
      .eq('property_id', propertyId)
      .select('id')
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: 'Failed to remove tenant' },
        { status: 500 }
      );
    }

    if (!removed)
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 });
    return NextResponse.json({ success: true });
  }
);

/** Retry delivery for an existing contact without creating another record. */
export const PATCH = withApiHandler(
  { roles: ['homeowner', 'admin'] },
  async (req, { user, params }) => {
    const parsed = z
      .object({ tenantId: z.string().uuid() })
      .safeParse(await req.json());
    if (!parsed.success)
      return NextResponse.json({ error: 'Invalid contact' }, { status: 400 });
    const property = await getPropertyForManagement(
      user,
      params.id,
      'manage_contacts'
    );
    await requireLandlordPlan(property.owner_id, user.role);
    const { data: tenant, error } = await serverSupabase
      .from('property_tenants')
      .select(
        'id, name, email, invitation_token, invitation_accepted_at, user_id'
      )
      .eq('id', parsed.data.tenantId)
      .eq('property_id', params.id)
      .eq('is_active', true)
      .maybeSingle();
    if (error)
      return NextResponse.json(
        { error: 'Unable to load contact' },
        { status: 500 }
      );
    if (!tenant)
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 });
    if (
      tenant.user_id ||
      tenant.invitation_accepted_at ||
      !tenant.email ||
      !tenant.invitation_token
    )
      return NextResponse.json(
        { error: 'This contact does not need an invitation' },
        { status: 409 }
      );
    let sent = false;
    try {
      const delivery = await deliverTenantInvitation(tenant.id, params.id, () =>
        EmailService.sendTenantInviteEmail(tenant.email!, {
          tenantName: tenant.name,
          propertyAddress: 'your property',
          landlordName: 'Your property manager',
          inviteUrl: `${process.env.NEXT_PUBLIC_APP_URL || 'https://mintenance.co.uk'}/register/invitation?token=${encodeURIComponent(tenant.invitation_token)}`,
        })
      );
      if (!delivery.reserved)
        return NextResponse.json(
          {
            invitation_sent: false,
            error:
              'An invitation was attempted recently or is no longer needed. Wait 15 minutes before retrying; check whether it already arrived.',
          },
          { status: 409 }
        );
      sent = delivery.sent;
    } catch {
      logger.warn('Tenant invitation retry unavailable', {
        tenantId: tenant.id,
      });
    }
    return NextResponse.json(
      {
        invitation_sent: sent,
        ...(!sent
          ? {
              error:
                'Invitation delivery was not confirmed. Check whether it arrived before retrying in 15 minutes.',
            }
          : {}),
      },
      { status: sent ? 200 : 503 }
    );
  }
);
