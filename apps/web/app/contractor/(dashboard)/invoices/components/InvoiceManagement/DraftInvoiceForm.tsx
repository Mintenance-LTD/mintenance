'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { formatCurrency, type Invoice } from './types';

const newLine = (id: number) => ({
  id,
  description: '',
  quantity: '1',
  price: '',
});
const input =
  'mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-teal-700';
const action =
  'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-3 font-semibold disabled:opacity-50';

export function DraftInvoiceForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial?: Invoice;
  onSaved: (invoice: Invoice) => void;
  onCancel: () => void;
}) {
  const nextId = useRef(initial?.line_items?.length || 1);
  const heading = initial ? 'Edit invoice' : 'New invoice';
  const saving = useRef(false);
  const [lines, setLines] = useState(() =>
    initial?.line_items?.length
      ? initial.line_items.map((line, id) => ({
          id,
          description: line.description,
          quantity: String(line.quantity),
          price: String(line.unit_price),
        }))
      : [newLine(0)]
  );
  const [tax, setTax] = useState(String(initial?.tax_rate ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const subtotal = lines.reduce(
    (sum, line) => sum + Number(line.price) * Number(line.quantity),
    0
  );
  const vat = (subtotal * Number(tax)) / 100;
  function change(
    id: number,
    field: 'description' | 'quantity' | 'price',
    value: string
  ) {
    setLines((prev) =>
      prev.map((line) => (line.id === id ? { ...line, [field]: value } : line))
    );
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving.current) return;
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '').trim();
    const lineItems = lines.map((line) => ({
      description: line.description.trim(),
      quantity: Number(line.quantity),
      unit_price: Number(line.price),
    }));
    if (
      !field('clientName') ||
      !field('title') ||
      lineItems.some((item) => !item.description)
    ) {
      setError('Enter a client name, title and a description for every item.');
      return;
    }
    if (
      lines.some((line) =>
        [line.quantity, line.price].some(
          (value) => !/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(value)
        )
      )
    ) {
      setError('Use up to two decimal places for quantities and prices.');
      return;
    }
    if (subtotal <= 0) {
      setError('Add at least one item with a price above £0.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(
        '/api/contractor/invoices' +
          (initial ? '?id=' + encodeURIComponent(initial.id) : ''),
        {
          method: initial ? 'PATCH' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(await getCsrfHeaders()),
          },
          body: JSON.stringify({
            clientName: field('clientName'),
            clientEmail: field('clientEmail'),
            title: field('title'),
            lineItems,
            taxRate: Number(tax),
            ...(!initial && { status: 'draft' }),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.invoice?.id || data.invoice.status !== 'draft') {
        setError(
          res.status === 401
            ? 'Sign in again to save this invoice.'
            : 'Could not save your draft. Check the details and try again.'
        );
        return;
      }
      onSaved(data.invoice);
    } catch {
      setError(
        'Could not confirm the save. Check your invoices before retrying to avoid a duplicate.'
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      aria-label={heading}
      onSubmit={submit}
      className='mb-6 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-800 shadow-sm sm:p-6'
    >
      <h2 className='text-xl font-semibold'>{heading}</h2>
      <p className='mb-5 mt-1 text-slate-600'>
        {initial ? 'The due date stays the same.' : 'Due in 30 days.'} Saving a
        draft won’t email your client.
      </p>
      <fieldset disabled={busy} className='min-w-0 space-y-5'>
        <div className='grid gap-4 sm:grid-cols-2'>
          <label>
            Client name
            <input
              autoFocus
              required
              name='clientName'
              defaultValue={initial?.client_name}
              maxLength={200}
              className={input}
            />
          </label>
          <label>
            Client email
            <input
              required
              name='clientEmail'
              defaultValue={initial?.client_email}
              type='email'
              maxLength={254}
              className={input}
            />
          </label>
          <label className='sm:col-span-2'>
            Invoice title
            <input
              required
              name='title'
              defaultValue={initial?.title ?? ''}
              maxLength={200}
              placeholder='e.g. Bathroom repairs'
              className={input}
            />
          </label>
        </div>
        {lines.map((line, index) => (
          <fieldset
            key={line.id}
            className='min-w-0 border-t border-slate-200 pt-3'
          >
            <legend className='pr-2 font-semibold'>Item {index + 1}</legend>
            <div className='grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_9rem_auto]'>
              <label className='col-span-2 min-w-0 sm:col-span-1'>
                Description
                <input
                  required
                  className={input}
                  maxLength={500}
                  value={line.description}
                  onChange={(e) =>
                    change(line.id, 'description', e.target.value)
                  }
                />
              </label>
              <label>
                Quantity
                <input
                  className={input}
                  required
                  type='number'
                  step='any'
                  min='0.01'
                  max='99999'
                  value={line.quantity}
                  onChange={(e) => change(line.id, 'quantity', e.target.value)}
                />
              </label>
              <label>
                Unit price (£)
                <input
                  className={input}
                  required
                  type='number'
                  step='any'
                  min='0'
                  max='999999.99'
                  value={line.price}
                  onChange={(e) => change(line.id, 'price', e.target.value)}
                />
              </label>
              {lines.length > 1 && (
                <button
                  type='button'
                  aria-label={'Remove item ' + (index + 1)}
                  className='rounded-lg p-3 text-rose-700 hover:bg-rose-50'
                  onClick={() =>
                    setLines(lines.filter((item) => item.id !== line.id))
                  }
                >
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          </fieldset>
        ))}
        <button
          type='button'
          className={action + ' bg-teal-50 text-teal-900'}
          onClick={() => setLines([...lines, newLine(nextId.current++)])}
        >
          <Plus size={16} /> Add item
        </button>
        <div className='flex flex-wrap justify-between gap-5 border-t border-slate-200 pt-4'>
          <label>
            VAT rate
            <select
              className={input}
              value={tax}
              onChange={(e) => setTax(e.target.value)}
            >
              {!['0', '5', '20'].includes(tax) && (
                <option value={tax}>{tax}%</option>
              )}
              <option value='0'>No VAT</option>
              <option value='5'>5%</option>
              <option value='20'>20%</option>
            </select>
          </label>
          <dl aria-live='polite' className='min-w-48 space-y-1 tabular-nums'>
            {[
              ['Subtotal', subtotal],
              ['VAT', vat],
              ['Total', subtotal + vat],
            ].map(([name, amount]) => (
              <div
                key={name}
                className='flex justify-between gap-6 last:text-lg last:font-bold'
              >
                <dt>{name}</dt>
                <dd>{formatCurrency(Number(amount))}</dd>
              </div>
            ))}
          </dl>
        </div>
        {error && (
          <p role='alert' className='text-rose-700'>
            {error}
          </p>
        )}
        <div className='flex flex-wrap justify-end gap-2'>
          <button type='button' onClick={onCancel} className={action}>
            Cancel
          </button>
          <button type='submit' className={action + ' bg-teal-800 text-white'}>
            {busy ? 'Saving…' : 'Save draft'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
