import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import s from './property.module.css';

const routes = [
  {
    title: 'Homeowners',
    description: 'Find a tradesperson and manage repairs.',
    href: '/for-homeowners',
    icon: (
      <>
        <path fill='#a5e4c6' stroke='none' d='M10 25 27 9l16 16v19H10z' />
        <path d='m4 24 22-19 22 19M9 21v25h34V21M21 46V30h10v16M37 14V7h6v12' />
        <circle cx='26' cy='21' r='3' fill='white' />
      </>
    ),
  },
  {
    title: 'Letting agents',
    description: 'Track tenant reports across your portfolio.',
    href: '/for-letting-agents',
    icon: (
      <>
        <path fill='#a5e4c6' d='M9 46V9l20-4v41' />
        <path d='M29 16h14v30M4 46h44M16 16h1m5 0h1m-7 7h1m5 0h1m-7 7h1m5 0h1m12-6h2m-2 7h2m-2 7h2M16 46v-9h6v9' />
      </>
    ),
  },
  {
    title: 'Contractors',
    description: 'Win local work and run your business.',
    href: '/for-contractors',
    icon: (
      <>
        <path
          d='M7 34v-4c0-9 5-16 13-19l1 14m10 0 1-14c8 3 13 10 13 19v4'
          fill='#a5e4c6'
        />
        <path
          d='m21 25-1-15c0-3 12-3 12 0l-1 15M7 33h38l4 6c-7 6-39 6-46 0zM14 30v-4m24 4v-4'
          fill='white'
        />
      </>
    ),
  },
];
export function AudienceLinks() {
  return (
    <section aria-label='Explore by role' className={s.audiences}>
      <div className={s.wrap}>
        {routes.map(({ icon, title, href, description }) => (
          <Link key={href} href={href}>
            <svg
              aria-hidden='true'
              viewBox='0 0 52 52'
              width='50'
              height='50'
              fill='none'
              stroke='currentColor'
              strokeLinecap='round'
              strokeLinejoin='round'
              strokeWidth='2.25'
            >
              {icon}
            </svg>
            <div>
              <h2>
                {title} <ArrowUpRight size={18} aria-hidden />
              </h2>
              <p>{description}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
