import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH } from '@/app/api/contractor/invoices/route';

const { from, send } = vi.hoisted(() => ({ from: vi.fn(), send: vi.fn() }));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from },
  createRequestScopedClient: () => ({ from }),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler:
    (_config: unknown, handler: (request: Request, ctx: unknown) => unknown) =>
    (req: Request) =>
      handler(req, { user: { id: 'contractor', role: 'contractor' } }),
}));
vi.mock('@/lib/email-service', () => ({
  EmailService: { sendInvoiceNotificationEmail: send },
}));
vi.mock('@/lib/services/notifications/NotificationService', () => ({
  NotificationService: { createNotification: vi.fn() },
}));

const row = {
  id: 'draft-1',
  contractor_id: 'contractor',
  status: 'draft',
  client_email: 'synthetic@example.com',
  invoice_number: 'INV-1',
  tax_rate: 20,
};
const update = vi.fn();
function setup(status: string) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    update,
    single: vi.fn().mockResolvedValue({ data: { ...row, status } }),
  };
  update.mockReturnValue(query);
  from.mockReturnValue(query);
  return query;
}
beforeEach(() => vi.resetAllMocks());
function patch(body: unknown) {
  const request = new NextRequest(
    'https://example.com/api/contractor/invoices?id=draft-1',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
  return (PATCH as unknown as (request: NextRequest) => Promise<Response>)(
    request
  );
}
it('maps web draft fields to database columns and calculates totals without emailing', async () => {
  const q = setup('draft');
  const lineItems = [{ description: 'Repairs', quantity: 2, unit_price: 12.5 }];
  const res = await patch({ clientName: 'Example', lineItems, taxRate: 20 });
  expect(res.status).toBe(200);
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({
      client_name: 'Example',
      line_items: lineItems,
      tax_rate: 20,
      subtotal: 25,
      tax_amount: 5,
      total_amount: 30,
    })
  );
  expect(update.mock.calls[0][0]).not.toHaveProperty('lineItems');
  expect(q.eq).toHaveBeenCalledWith('contractor_id', 'contractor');
  expect(q.eq).toHaveBeenCalledWith('status', 'draft');
  expect(send).not.toHaveBeenCalled();
});
it.each([true, false])(
  'reports email acceptance as %s and keeps an overdue invoice overdue on reminder',
  async (accepted) => {
    setup('overdue');
    send.mockResolvedValue(accepted);
    const res = await patch({ reminder: true });
    const body = await res.json();
    expect(body.emailSent).toBe(accepted);
    expect(send).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).not.toHaveProperty('reminder');
    expect(update.mock.calls[0][0]).not.toHaveProperty('status');
  }
);
