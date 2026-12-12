'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, ArrowRight, Play } from 'lucide-react';
import { AGENCY_DEMO_PATH } from '@/lib/marketing/public-journey';
import s from './property.module.css';

type Action = { label: string; href: string };
export type Story = {
  photo: 'street' | 'visit' | 'agency' | 'trade';
  eyebrow: string;
  title: string;
  accent: string;
  description: string;
  primary: Action;
  secondary: Action;
};

const stories: Story[] = [
  {
    photo: 'street',
    eyebrow: 'Property management & maintenance',
    title: 'Property care,',
    accent: 'made simple.',
    description:
      'Manage your properties, find local contractors and track every repair from first report to final payment.',
    primary: { label: 'Get started free', href: '/register' },
    secondary: { label: 'Watch demo', href: '#watch-demo' },
  },
  {
    photo: 'agency',
    eyebrow: 'For letting agents',
    title: 'Every property,',
    accent: 'in one place.',
    description:
      'Turn tenant reports into jobs, assign the next step and keep a repair history for every address.',
    primary: { label: 'Book a demo', href: AGENCY_DEMO_PATH },
    secondary: { label: 'Explore agency tools', href: '/for-letting-agents' },
  },
  {
    photo: 'trade',
    eyebrow: 'For contractors',
    title: 'Find local work.',
    accent: 'Run your trade.',
    description:
      'Review nearby jobs, send clear quotes and manage visits, paperwork and payments in one workspace.',
    primary: {
      label: 'Join as a contractor',
      href: '/register?role=contractor',
    },
    secondary: { label: 'Watch demo', href: '#demo-local-work' },
  },
];

export function Actions({
  primary,
  secondary,
}: {
  primary: Action;
  secondary?: Action;
}) {
  // In-page tour links need a browser hashchange to select the right video.
  const SecondaryLink = secondary?.href.startsWith('#') ? 'a' : Link;
  return (
    <div className={s.actions}>
      <Link className={s.primary} href={primary.href}>
        {primary.label}
        <ArrowRight size={19} aria-hidden />
      </Link>
      {secondary && (
        <SecondaryLink className={s.secondary} href={secondary.href}>
          {secondary.label.startsWith('Watch') && (
            <Play size={16} strokeWidth={1.7} fill='currentColor' aria-hidden />
          )}
          {secondary.label}
        </SecondaryLink>
      )}
    </div>
  );
}

export function PropertyHero({ story }: { story?: Story }) {
  const [slide, setSlide] = useState(0);
  const current = story ?? stories[slide];
  const { photo, eyebrow, title, accent, description } = current;
  const move = (step: number) =>
    setSlide((i) => (i + step + stories.length) % stories.length);
  return (
    <section
      className={s.hero}
      data-photo={photo}
      data-static={!!story}
      aria-label={story ? eyebrow : 'Mintenance overview'}
      aria-roledescription={story ? undefined : 'carousel'}
    >
      <Image
        key={photo}
        src={'/media/landing/' + photo + '.webp'}
        alt=''
        fill
        sizes='100vw'
        preload
        unoptimized
        className={s.scene}
      />
      <div className={s.wrap}>
        <div aria-live='polite' aria-atomic='true' className={s.intro}>
          <p className={s.kicker}>{eyebrow}</p>
          <h1>
            {title} <em>{accent}</em>
          </h1>
          <p className={s.lead}>{description}</p>
          <Actions primary={current.primary} secondary={current.secondary} />
        </div>
        {!story && (
          <div className={s.carousel}>
            <span aria-label={'Slide ' + (slide + 1) + ' of ' + stories.length}>
              0{slide + 1}
              <i />0{stories.length}
            </span>
            <button
              type='button'
              onClick={() => move(-1)}
              aria-label='Previous slide'
            >
              <ArrowLeft aria-hidden size={20} />
            </button>
            <button
              type='button'
              onClick={() => move(1)}
              aria-label='Next slide'
            >
              <ArrowRight aria-hidden size={20} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
