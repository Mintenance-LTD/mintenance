'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { LineItem, BidJobRoomScope } from './bidSubmissionTypes';
import {
  linePence,
  money,
  newLine,
  pricePattern,
  validLine,
} from './bidPricing';

const input =
  'mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#b9cdc4] bg-white px-2 py-2 text-base font-normal focus:outline-[#18634f]';
type Props = {
  lineItems: LineItem[];
  rooms: BidJobRoomScope[];
  onChange: (items: LineItem[]) => void;
  showErrors: boolean;
};

export function BidFormAdvancedMode({
  lineItems,
  rooms,
  onChange,
  showErrors,
}: Props) {
  function update(item: LineItem, fields: Partial<LineItem>) {
    const next = { ...item, ...fields };
    // Apply a room and its default area together so a second state
    // update never restores the previous unit or room.
    if (
      ('unit' in fields || 'room_id' in fields) &&
      next.unit === 'sqm' &&
      next.room_id &&
      (next.quantity === 1 || !next.quantity)
    ) {
      const size = Number(
        rooms.find((r) => r.id === next.room_id)?.size_sqm_at_post
      );
      if (size > 0) next.quantity = size;
    }
    next.total = linePence(next) / 100;
    onChange(lineItems.map((row) => (row.id === item.id ? next : row)));
  }

  return (
    <div className='min-w-0 space-y-3'>
      {lineItems.map((item, index) => {
        const sqm = item.unit === 'sqm';
        const invalid = showErrors && !validLine(item);
        return (
          <fieldset
            key={item.id}
            className='min-w-0 rounded-xl border border-[#d2e3da] bg-[#f6faf8] p-3 text-sm font-semibold'
          >
            <legend className='sr-only'>Item {index + 1}</legend>
            <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
              <span className='text-[#175544]'>
                Item {index + 1} · {money(linePence(item) / 100)}
              </span>
              {lineItems.length > 1 && (
                <button
                  type='button'
                  onClick={() =>
                    onChange(lineItems.filter((row) => row.id !== item.id))
                  }
                  className='inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[#92352b] hover:bg-white'
                  aria-label={`Remove item ${index + 1}`}
                >
                  <Trash2 aria-hidden size={16} />
                  Remove
                </button>
              )}
            </div>
            <label className='block'>
              Description
              <input
                className={input}
                aria-invalid={invalid && !item.description.trim()}
                maxLength={500}
                required
                value={item.description}
                onChange={(e) => update(item, { description: e.target.value })}
                placeholder='e.g. Garden clearance'
              />
            </label>
            <div className='mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3'>
              <label className='col-span-2 min-w-0 sm:col-span-1'>
                Cost type
                <select
                  className={input}
                  value={item.type}
                  onChange={(e) =>
                    update(item, { type: e.target.value as LineItem['type'] })
                  }
                >
                  <option value='labor'>Labour</option>
                  <option value='material'>Materials</option>
                  <option value='equipment'>Equipment</option>
                </select>
              </label>
              <label className='min-w-0'>
                {sqm ? 'Area (m²)' : 'Quantity'}
                <input
                  required
                  type='number'
                  inputMode='decimal'
                  step='any'
                  min='0'
                  value={item.quantity || ''}
                  className={input}
                  onChange={(e) =>
                    update(item, { quantity: Number(e.target.value) })
                  }
                  aria-invalid={invalid && item.quantity <= 0}
                />
              </label>
              <label className='min-w-0'>
                {sqm ? 'Price (£/m²)' : 'Unit price (£)'}
                <input
                  required
                  type='number'
                  inputMode='decimal'
                  min='0'
                  step='0.01'
                  placeholder='0.00'
                  aria-invalid={
                    invalid &&
                    (!pricePattern.test(String(item.unitPrice)) ||
                      !Number.isSafeInteger(linePence(item)))
                  }
                  value={Number.isFinite(item.unitPrice) ? item.unitPrice : ''}
                  className={input}
                  onChange={(e) =>
                    update(item, {
                      unitPrice:
                        e.target.value === '' ? NaN : Number(e.target.value),
                    })
                  }
                />
              </label>
            </div>
            {(rooms.length > 0 || sqm || item.room_id) && (
              <div className='mt-3 grid gap-3 sm:grid-cols-2'>
                <label>
                  Bill by
                  <select
                    className={input}
                    value={item.unit ?? 'item'}
                    onChange={(e) =>
                      update(item, { unit: e.target.value as LineItem['unit'] })
                    }
                  >
                    <option value='item'>Each</option>
                    <option value='sqm'>Per m²</option>
                  </select>
                </label>
                <label className='min-w-0'>
                  Room (optional)
                  <select
                    className={input}
                    value={item.room_id ?? ''}
                    onChange={(e) =>
                      update(item, { room_id: e.target.value || null })
                    }
                  >
                    <option value=''>All rooms</option>
                    {item.room_id &&
                      !rooms.some((r) => r.id === item.room_id) && (
                        <option value={item.room_id}>Saved room</option>
                      )}
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.size_sqm_at_post != null
                          ? ' · ' + r.size_sqm_at_post + ' m²'
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {invalid && (
              <p className='mt-2 text-[#a13325]'>
                Add a description, a positive quantity and a price in pounds and
                pence.
              </p>
            )}
          </fieldset>
        );
      })}
      <button
        type='button'
        className='flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#71a594] font-semibold text-[#155547] hover:bg-[#edf6f2]'
        onClick={() => onChange([...lineItems, newLine(crypto.randomUUID())])}
      >
        <Plus size={18} aria-hidden />
        Add item
      </button>
    </div>
  );
}
