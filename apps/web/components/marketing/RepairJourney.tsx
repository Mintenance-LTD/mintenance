'use client';
import { useState } from 'react';
import {
  ClipboardCheck,
  Camera,
  CalendarCheck,
  FileSignature,
  ShieldCheck,
  Building2,
  Inbox,
  Users,
  BadgeCheck,
  MapPinned,
  Receipt,
  FolderCheck,
} from 'lucide-react';
import { AGENCY_DEMO_PATH } from '@/lib/marketing/public-journey';
import { Steps } from './Sections';
import s from './journey.module.css';

const journeys = [
  {
    label: 'Homeowners',
    title: 'Get a repair sorted.',
    link: { href: '/register?role=homeowner', label: 'Post your first job' },
    items: [
      {
        icon: Camera,
        title: 'Post the problem',
        description:
          'Choose your address, share photos and describe the repair. Include your preferred dates.',
      },
      {
        icon: ClipboardCheck,
        title: 'Compare proposals',
        description:
          'Look at the scope, price and timing together. Check past work and relevant qualifications.',
      },
      {
        icon: FileSignature,
        title: 'Agree and fund',
        description:
          'Confirm the details in writing, sign the agreement and fund the job before work starts.',
      },
      {
        icon: ShieldCheck,
        title: 'Review the work',
        description:
          'Check the photos and finished repair. Raise any issues before you approve the job.',
      },
    ],
  },
  {
    label: 'Letting agents',
    title: 'From tenant report to property record.',
    link: { href: AGENCY_DEMO_PATH, label: 'Book an agency demo' },
    items: [
      {
        icon: Inbox,
        title: 'Collect the report',
        description:
          'Share a property reporting link. The tenant can describe the issue and add photos to a private case.',
      },
      {
        icon: Users,
        title: 'Assign a team member',
        description:
          'Review the report in your Action queue. Give one person responsibility for the next step.',
      },
      {
        icon: CalendarCheck,
        title: 'Coordinate the repair',
        description:
          'Create a job from the report. Agree the visit and follow the contractor’s updates and completion photos.',
      },
      {
        icon: Building2,
        title: 'Keep the history',
        description:
          'Bring up the report, job and updates at the property when the landlord asks what happened.',
      },
    ],
  },
  {
    label: 'Contractors',
    title: 'Take a job from quote to payment.',
    link: {
      href: '/register?role=contractor',
      label: 'Create a contractor profile',
    },
    items: [
      {
        icon: BadgeCheck,
        title: 'Get ready to bid',
        description:
          'Set up a profile with your trade, business details and insurance for review.',
      },
      {
        icon: MapPinned,
        title: 'Find local jobs',
        description:
          'Explore the job map, review the brief and send a clear proposal with your availability and price.',
      },
      {
        icon: FolderCheck,
        title: 'Record the work',
        description:
          'Check the signed agreement and funding before starting. Add photos before and after the repair.',
      },
      {
        icon: Receipt,
        title: 'Follow payment',
        description:
          'Submit the completed job for review. Check payment status and track the payout separately.',
      },
    ],
  },
];
export function RepairJourney({ agency = false }: { agency?: boolean }) {
  const [role, setRole] = useState(agency ? 1 : 0);
  const current = journeys[role];
  return (
    <div id='steps' className={s.journey}>
      {!agency && (
        <div className={s.tabs} role='group' aria-label='Show the steps for'>
          {journeys.map(({ label }, i) => (
            <button
              key={label}
              type='button'
              onClick={() => setRole(i)}
              aria-pressed={i === role}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div aria-live='polite'>
        <Steps
          eyebrow={current.label}
          title={current.title}
          items={current.items}
          more={current.link}
        />
      </div>
    </div>
  );
}
