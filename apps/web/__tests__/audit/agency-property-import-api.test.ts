// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/portfolio/import/route';
import { isValidUUID } from '@/lib/validation/uuid';

const m = vi.hoisted(() => ({
  db: vi.fn(),
  sponsor: vi.fn(),
  role: vi.fn(),
  org: vi.fn(),
  limit: vi.fn(),
  write: vi.fn(),
  config: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (config: unknown, handler: unknown) => {
    m.config(config);
    return handler;
  },
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { from: m.db } }));
vi.mock('@/lib/middleware/subscription-check', () => ({
  requirePortfolioModeSubscription: m.sponsor,
}));
vi.mock('@/lib/auth-manager/org-roles', () => ({ requireOrgRole: m.role }));
vi.mock('@/lib/subscription/agency-access', () => ({
  teamOrganization: m.org,
}));
vi.mock('@/lib/feature-access-config', () => ({ getFeatureLimit: m.limit }));

const orgId = '10000000-0000-4000-8000-000000000001';
const tenant = '20000000-0000-4000-8000-000000000001';
const row = (n: number) => ({
  row: n,
  name: 'Unit ' + n,
  address: n + ' Bridge Road',
  postcode: 'm11ae',
  city: 'Manchester',
  type: 'rental',
});
type DbRow = Record<string, unknown>;
let saved: DbRow[];
let badRead = false;
function run(rows: object[], action = 'import') {
  return POST(
    new NextRequest('https://local.invalid/api/portfolio/import', {
      method: 'POST',
      body: JSON.stringify({ orgId, rows, action }),
    }),
    { user: { role: 'homeowner', id: 'actor' } } as never
  );
}
beforeEach(() => {
  saved = [];
  badRead = false;
  for (const mock of [m.db, m.sponsor, m.role, m.org, m.limit, m.write])
    mock.mockReset();
  m.sponsor.mockResolvedValue(null);
  m.role.mockResolvedValue({ org_role: 'owner' });
  m.org.mockResolvedValue({ name: 'North', agency: true, created_by: 'actor' });
  m.limit.mockReturnValue('unlimited');
  m.write.mockImplementation((fields: DbRow[]) => {
    const created = fields.filter((f) => !saved.some((s) => s.id === f.id));
    saved.push(...created);
    return { data: created.map((f) => ({ id: f.id })), error: null };
  });
  m.db.mockImplementation((table: string) => {
    expect(table).toBe('properties');
    let values = saved.slice();
    let limit = Infinity;
    let writing: DbRow[] | undefined;
    const chain = {
      select: () => chain,
      eq: (key: string, value: string) => {
        values = values.filter((r) => r[key] === value);
        return chain;
      },
      gt: (key: string, value: string) => {
        values = values.filter((r) => String(r[key]) > value);
        return chain;
      },
      order: () => chain,
      limit: (count: number) => {
        limit = count;
        return chain;
      },
      upsert: (fields: DbRow[], options: unknown) => {
        expect(options).toEqual({ onConflict: 'id', ignoreDuplicates: true });
        writing = fields;
        return chain;
      },
      then: (resolve: (result: unknown) => unknown) =>
        resolve(
          writing
            ? m.write(writing)
            : {
                data: values.slice(0, limit),
                count: values.length,
                error: badRead ? new Error('failed') : null,
              }
        ),
    };
    return chain;
  });
});

it('previews without writes and checks only the selected workspace for duplicates', async () => {
  saved.push(
    { ...row(2), org_id: tenant, id: 'x' },
    { ...row(3), org_id: orgId, id: 'y' }
  );
  const response = await run([row(2), row(3)], 'preview');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toMatchObject({
    orgId,
    workspace: 'North',
    rows: [{ status: 'ready' }, { status: 'duplicate' }],
  });
  expect(m.sponsor).toHaveBeenCalledWith(expect.anything(), 'actor', { orgId });
  expect(m.role).toHaveBeenCalledWith(orgId, 'actor', ['owner']);
  expect(m.write).not.toHaveBeenCalled();
});
it('only creates validated records, on the selected organisation and authenticated owner', async () => {
  const response = await run([
    row(2),
    { ...row(3), postcode: '' },
    { ...row(4), address: '2 BRIDGE ROAD' },
  ]);
  expect((await response.json()).rows.map((r: DbRow) => r.status)).toEqual([
    'imported',
    'invalid',
    'duplicate',
  ]);
  expect(saved).toEqual([
    {
      id: expect.stringMatching(/^[a-f0-9-]{36}$/),
      owner_id: 'actor',
      org_id: orgId,
      property_name: 'Unit 2',
      property_type: 'rental',
      address: '2 Bridge Road',
      city: 'Manchester',
      postcode: 'M1 1AE',
      country: 'United Kingdom',
      is_primary: false,
    },
  ]);
  expect(isValidUUID(String(saved[0].id))).toBe(true);
  expect(m.limit).toHaveBeenCalledWith(
    'HOMEOWNER_PROPERTY_LIMIT',
    'homeowner',
    'agency'
  );
});
it('enforces the actual request size even when no content-length is supplied', async () => {
  const huge =
    JSON.stringify({ orgId, action: 'import', rows: [row(2)] }) +
    ' '.repeat(2 * 1024 * 1024);
  const req = new NextRequest('https://local.invalid/api/portfolio/import', {
    method: 'POST',
    body: huge,
  });
  await expect(
    POST(req, { user: { id: 'actor', role: 'homeowner' } } as never)
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(m.sponsor).not.toHaveBeenCalled();
  expect(m.db).not.toHaveBeenCalled();
});
it('rechecks all duplicates and subscription rights at commit after preview', async () => {
  expect((await (await run([row(2)], 'preview')).json()).rows[0].status).toBe(
    'ready'
  );
  saved.push({ ...row(2), org_id: orgId, id: 'just-created' });
  expect((await (await run([row(2)])).json()).rows[0].status).toBe('duplicate');
  m.sponsor.mockResolvedValueOnce(Response.json({}, { status: 402 }));
  expect((await run([row(3)])).status).toBe(402);
  expect(m.write).not.toHaveBeenCalled();
});
it('rejects forged fields, duplicate numbers, unsupported actions and oversized lists', async () => {
  for (const rows of [
    [{ ...row(2), owner_id: 'victim', org_id: tenant }],
    [row(2), row(2)],
    Array.from({ length: 251 }, (_, i) => row(i + 2)),
  ]) {
    await expect(run(rows)).rejects.toMatchObject({ statusCode: 400 });
  }
  await expect(run([row(2)], 'update')).rejects.toMatchObject({
    statusCode: 400,
  });
  expect(m.db).not.toHaveBeenCalled();
});
it('requires current workspace coverage and the original billing owner on preview and write', async () => {
  for (const mode of ['preview', 'import']) {
    m.sponsor.mockResolvedValueOnce(Response.json({}, { status: 402 }));
    expect((await run([row(2)], mode)).status).toBe(402);
    m.role.mockRejectedValueOnce(new Error('Owner only'));
    await expect(run([row(2)], mode)).rejects.toThrow('Owner only');
    m.org.mockResolvedValueOnce({ agency: true, created_by: 'different' });
    await expect(run([row(2)], mode)).rejects.toMatchObject({
      statusCode: 403,
    });
  }
  expect(m.db).not.toHaveBeenCalled();
});
it('deducts all owned properties from a numeric plan cap and fails closed on a broken lookup', async () => {
  m.limit.mockReturnValue(2);
  saved.push({ ...row(8), id: 'old', org_id: tenant, owner_id: 'actor' });
  const response = await run([row(2), row(3)]);
  expect((await response.json()).rows).toMatchObject([
    { status: 'imported' },
    { status: 'invalid', message: 'Property limit reached.' },
  ]);
  badRead = true;
  await expect(run([row(5)])).rejects.toMatchObject({ statusCode: 500 });
  expect(m.write).toHaveBeenCalledOnce();
});
it('checks existing properties beyond the first database page', async () => {
  saved = Array.from({ length: 501 }, (_, i) => ({
    ...row(i + 2),
    id: String(i).padStart(4, '0'),
    org_id: orgId,
  }));
  expect((await (await run([row(502)])).json()).rows[0].status).toBe(
    'duplicate'
  );
  expect(m.write).not.toHaveBeenCalled();
});
it('reports partial success and safely retries after a response is lost', async () => {
  const rows = Array.from({ length: 53 }, (_, i) => row(i + 2));
  m.write.mockImplementationOnce((fields: DbRow[]) => {
    saved.push(...fields);
    return { data: fields };
  });
  m.write.mockImplementationOnce((fields: DbRow[]) => {
    saved.push(...fields);
    throw new Error('Transport lost');
  });
  const result = await (await run(rows)).json();
  expect(
    result.rows.filter((r: DbRow) => r.status === 'imported')
  ).toHaveLength(50);
  expect(result.rows.filter((r: DbRow) => r.status === 'failed')).toHaveLength(
    3
  );
  const retry = await (await run(rows.slice(50))).json();
  expect(retry.rows.every((r: DbRow) => r.status === 'duplicate')).toBe(true);
  expect(saved).toHaveLength(53);
});
it('uses a stable workspace address ID and never overwrites a concurrent insertion', async () => {
  m.write.mockReturnValue({ data: [], error: null });
  const first = await (await run([row(2)])).json();
  await run([
    {
      ...row(2),
      name: 'New label',
      address: '2 BRIDGE ROAD',
      postcode: 'M1 1AE',
    },
  ]);
  expect(first.rows[0].status).toBe('duplicate');
  expect(m.write.mock.calls[0][0][0].id).toBe(m.write.mock.calls[1][0][0].id);
});
it.each(['42501', 'PPL01'])(
  'reports a database access or quota refusal %s without claiming success',
  async (code) => {
    m.write.mockReturnValueOnce({ error: { code } });
    expect((await (await run([row(2)])).json()).rows[0].status).toBe('failed');
    expect(saved).toHaveLength(0);
  }
);
