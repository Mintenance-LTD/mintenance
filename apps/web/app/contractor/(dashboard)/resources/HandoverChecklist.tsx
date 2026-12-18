'use client';

import { useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';

const tasks = [
  'Check the agreed scope and any approved changes.',
  'Record the work completed and any outstanding items.',
  'Attach completion photos to the job.',
  'Share care instructions and warranty details.',
  'Agree any follow-up dates with the customer.',
  'Send the final paperwork.',
];

export function HandoverChecklist() {
  const [checked, setChecked] = useState(() => tasks.map(() => false));
  const count = checked.filter(Boolean).length;
  const text = tasks
    .map((task, i) => (checked[i] ? '[x] ' : '[ ] ') + task)
    .join('\n');

  return (
    <section className='rounded-2xl border border-emerald-900/15 bg-white p-5 sm:p-6'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h2 className='text-xl font-bold'>Handover checklist</h2>
        <span
          role='status'
          className='rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-teal-900'
        >
          {count} of {tasks.length} done
        </span>
      </div>
      <p className='mt-2 mb-3 text-sm text-slate-600'>
        Download a copy before leaving this page. Ticking items here won’t
        update a job.
      </p>
      {tasks.map((task, i) => (
        <label
          key={task}
          className='flex items-start gap-3 border-t border-slate-100 py-3 cursor-pointer'
        >
          <input
            type='checkbox'
            checked={checked[i]}
            onChange={() =>
              setChecked((prev) => prev.map((v, j) => (j === i ? !v : v)))
            }
            className='mt-0.5 size-5 shrink-0 accent-teal-800'
          />
          {task}
        </label>
      ))}
      <div className='mt-4 flex flex-wrap gap-2'>
        <a
          href={
            'data:text/plain;charset=utf-8,' +
            encodeURIComponent('Mintenance handover checklist\n\n' + text)
          }
          download='handover-checklist.txt'
          className='inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-800 px-4 text-sm font-semibold text-white hover:bg-teal-900'
        >
          <Download aria-hidden size={16} /> Download checklist
        </a>
        <button
          type='button'
          disabled={!count}
          onClick={() => setChecked(tasks.map(() => false))}
          className='inline-flex items-center gap-2 min-h-11 px-3 font-semibold text-sm text-teal-900 disabled:text-slate-500'
        >
          <RotateCcw aria-hidden size={16} /> Reset
        </button>
      </div>
    </section>
  );
}
