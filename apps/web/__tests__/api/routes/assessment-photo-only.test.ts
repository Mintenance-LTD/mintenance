// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/assessments/route';
import { GET } from '@/app/api/properties/[id]/assessments/route';

const m = vi.hoisted(() => ({ from: vi.fn(), authorize: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: m.from },
}));
vi.mock('@/lib/api/assessment-storage', () => ({
  resignAssessmentUrls: vi.fn(),
}));
vi.mock('@/lib/services/property-team/PropertyTeamService', () => ({
  PropertyTeamService: { authorize: m.authorize },
}));

const id = '00000000-0000-4000-8000-000000000001';
const call = (handler: unknown, body?: object) =>
  (handler as (request: NextRequest, context: unknown) => Promise<Response>)(
    new NextRequest(
      'http://localhost/api/test',
      body ? { method: 'POST', body: JSON.stringify(body) } : undefined
    ),
    { params: { id }, user: { id: 'owner' } }
  );

it('checks property permission and inserts a photo-only record without merging a walkthrough', async () => {
  m.authorize.mockResolvedValue({ authorized: true });
  const insert = vi.fn(() => ({
    select: () => ({ single: async () => ({ data: { id: 'saved' } }) }),
  }));
  m.from.mockReturnValue({ insert });
  const response = await call(POST, {
    property_id: id,
    assessment_data: { has_video: false, photo_count: 2 },
  });
  expect(m.authorize).toHaveBeenCalledWith('owner', id, 'view');
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    assessment: { id: 'saved' },
    merged_from_video_walkthrough: false,
  });
  expect(insert).toHaveBeenCalledWith(
    expect.objectContaining({ user_id: 'owner', property_id: id })
  );
});

it('keeps pending property records visible without treating required database defaults as results', async () => {
  m.authorize.mockResolvedValue({ authorized: true });
  const rows = [
    {
      id: 'saved',
      validation_status: 'pending',
      damage_type: 'general_damage',
      severity: 'early',
      confidence: 0,
      urgency: 'monitor',
    },
    {
      id: 'reviewed',
      validation_status: 'validated',
      damage_type: 'damp',
      severity: 'developing',
      confidence: 78,
      urgency: 'monitor',
    },
  ];
  m.from.mockImplementation((table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      order: () =>
        table === 'building_assessments'
          ? { limit: async () => ({ data: rows }) }
          : { data: [] },
    };
    return chain;
  });
  const response = await call(GET);
  const { assessments } = await response.json();
  expect(assessments[0]).toMatchObject({
    id: 'saved',
    damageType: null,
    urgency: null,
    confidence: null,
    severity: null,
  });
  expect(assessments[1]).toMatchObject({
    id: 'reviewed',
    damageType: 'damp',
    confidence: 78,
    severity: 'developing',
  });
});
