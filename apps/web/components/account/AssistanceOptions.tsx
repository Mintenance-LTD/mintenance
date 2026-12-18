import Link from 'next/link';
import {
  ArrowRight,
  CalendarDays,
  Camera,
  ClipboardCheck,
  Search,
  ShieldCheck,
} from 'lucide-react';

export function AssistanceOptions({
  contractor = false,
}: {
  contractor?: boolean;
}) {
  const options = contractor
    ? [
        {
          title: 'Find work',
          detail: 'Review suggested jobs and choose which ones to quote for.',
          href: '/contractor/discover',
          icon: Search,
        },
        {
          title: 'Your quotes',
          detail: 'Check your prices and scope of work.',
          href: '/contractor/quotes',
          icon: ClipboardCheck,
        },
        {
          title: 'Schedule',
          detail: 'Review your visits and availability.',
          href: '/contractor/scheduling',
          icon: CalendarDays,
        },
      ]
    : [
        {
          title: 'Optional photo check',
          detail:
            'Start a job and choose Check photos on the Photos step. You can edit the description before posting.',
          href: '/jobs/create',
          icon: Camera,
        },
        {
          title: 'Compare bids',
          detail: 'Open a job with pending bids to review prices and terms.',
          href: '/jobs',
          icon: ClipboardCheck,
        },
        {
          title: 'Visit confirmations',
          detail: 'Review appointment requests and respond yourself.',
          href: '/appointments/response',
          icon: CalendarDays,
        },
      ];
  return (
    <div>
      <h1 className='t-h1 text-3xl font-bold'>AI &amp; automation</h1>
      <p className='mt-2 mb-5 text-sm text-slate-600'>
        Use these tools when you need them. Review any suggestions before
        acting.
      </p>
      <div className='rounded-2xl border border-emerald-900/15 bg-white px-5 divide-y divide-emerald-950/10'>
        {options.map(({ title, detail, href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className='group flex items-center gap-4 py-5'
          >
            <span className='grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800'>
              <Icon size={20} />
            </span>
            <span className='flex-1'>
              <strong className='group-hover:underline'>{title}</strong>
              <span className='mt-1 block text-sm text-slate-600'>
                {detail}
              </span>
            </span>
            <ArrowRight size={18} className='text-emerald-800 shrink-0' />
          </Link>
        ))}
      </div>
      <div className='mt-4 flex items-start gap-3 rounded-xl bg-[var(--me-brand-soft,#e5f2ec)] p-4 text-sm text-emerald-950'>
        <ShieldCheck className='shrink-0' size={20} />
        <div>
          <strong>Manual approval required</strong>
          <p className='mt-1'>
            Only the homeowner or designated payer can accept a bid. Mintenance
            won’t accept bids automatically.
          </p>
        </div>
      </div>
    </div>
  );
}
