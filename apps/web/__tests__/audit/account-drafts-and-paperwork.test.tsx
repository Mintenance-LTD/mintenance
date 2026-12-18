import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { DraftInvoiceForm } from '@/app/contractor/(dashboard)/invoices/components/InvoiceManagement/DraftInvoiceForm';
import HomeownerDocumentsPage from '@/app/documents/page';

vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: { role: 'homeowner' }, loading: false }),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/csrf-client', () => ({
  getCsrfHeaders: async () => ({ 'x-csrf-token': 'test-only' }),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('keeps draft data after errors and never sends the invoice during creation', async () => {
  const onSaved = vi.fn();
  const invoice = { id: 'test-invoice', status: 'draft' };
  const post = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({}) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ invoice }) });
  vi.stubGlobal('fetch', post);
  render(<DraftInvoiceForm onCancel={vi.fn()} onSaved={onSaved} />);
  const input = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  input('Client name', 'Example Client');
  input('Client email', 'test@example.invalid');
  input('Invoice title', 'Painting');
  input('Description', 'Paint');
  input('Quantity', '2');
  input('Unit price (£)', '12.50');
  input('VAT rate', '20');
  fireEvent.click(screen.getByText('Add item'));
  fireEvent.click(screen.getByLabelText('Remove item 2'));
  expect(screen.getByText('£30.00')).toBeInTheDocument();
  fireEvent.submit(screen.getByRole('form'));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.submit(screen.getByRole('form'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(invoice));
  expect(post).toHaveBeenCalledTimes(2);
  for (const [path, options] of post.mock.calls) {
    expect(path).toBe('/api/contractor/invoices');
    expect(options.headers['x-csrf-token']).toBe('test-only');
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toMatchObject({
      status: 'draft',
      taxRate: 20,
      lineItems: [{ description: 'Paint', quantity: 2, unit_price: 12.5 }],
    });
  }
});
it('does not show invented counts while loading or after failure, and supports retry', async () => {
  const get = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        documents: [],
        counts: { total: 0, contracts: 0, bids: 0, payments: 0 },
      }),
    });
  vi.stubGlobal('fetch', get);
  render(<HomeownerDocumentsPage />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading job paperwork');
  expect(screen.queryByText('0')).toBeNull();
  await screen.findByRole('alert');
  expect(screen.queryByText('0')).toBeNull();
  fireEvent.click(screen.getByText('Try again'));
  await waitFor(() =>
    expect(screen.getAllByText('0').length).toBeGreaterThan(0)
  );
  expect(get).toHaveBeenCalledTimes(2);
});

it('saves corrections on the same draft without sending or creating a second invoice', async () => {
  const onSaved = vi.fn();
  const draft = {
    id: 'draft-1',
    invoice_number: 'INV-1',
    created_at: '2026-12-12',
    due_date: '2027-01-11',
    status: 'draft' as const,
    client_name: 'Name',
    client_email: 'test@example.invalid',
    title: 'Repairs',
    line_items: [{ description: 'Work', quantity: 2, unit_price: 10 }],
    tax_rate: 20,
    total_amount: 24,
  };
  const patch = vi
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ invoice: draft }) });
  vi.stubGlobal('fetch', patch);
  render(
    <DraftInvoiceForm onCancel={vi.fn()} initial={draft} onSaved={onSaved} />
  );
  expect(screen.getByText('£24.00')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Client name'), {
    target: { value: 'Corrected' },
  });
  fireEvent.submit(screen.getByRole('form'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(draft));
  const [path, options] = patch.mock.calls[0];
  expect(path).toBe('/api/contractor/invoices?id=draft-1');
  expect(options.method).toBe('PATCH');
  expect(JSON.parse(options.body)).toMatchObject({
    clientName: 'Corrected',
    lineItems: draft.line_items,
    taxRate: 20,
  });
  expect(JSON.parse(options.body)).not.toHaveProperty('status');
});
