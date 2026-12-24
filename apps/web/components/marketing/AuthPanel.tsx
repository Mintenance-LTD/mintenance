import Link from 'next/link';
import Image from 'next/image';
import s from './auth-panel.module.css';

export function LeafMark({ size = 22 }: { size?: number }) {
  return (
    <Image
      alt='Mintenance'
      src='/assets/logo-mark.png'
      width={size}
      height={size}
      unoptimized
    />
  );
}
export function AuthPanel({ register = false }: { register?: boolean }) {
  return (
    <aside
      className={
        (register ? 'register-brand-panel' : 'login-brand-panel') +
        ' ' +
        s.panel
      }
    >
      <picture>
        {/* The panel is hidden on narrow screens. Do not request its photo there. */}
        <source
          media='(max-width: 1023px)'
          srcSet='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='
        />
        <Image
          src={
            register
              ? '/media/landing/visit.webp'
              : '/media/landing/street.webp'
          }
          alt=''
          fill
          sizes='46vw'
          loading='eager'
          fetchPriority='high'
          className={s.photo}
        />
      </picture>
      <Link href='/' className={s.logo} aria-label='Mintenance home'>
        <LeafMark size={36} />
        Mintenance
      </Link>
      <div>
        <p className={s.title}>
          {register ? 'One place for' : 'Property care,'}{' '}
          <em>{register ? 'every repair.' : 'made simple.'}</em>
        </p>
        <p>
          {register
            ? 'Bring quotes, visits and payments together, whether you’re looking after a home or running your trade.'
            : 'Pick up where you left off. Check your next visit, follow a job or review the finished work.'}
        </p>
        <Link href='/how-it-works#watch-demo' className={s.more}>
          Explore the app <span aria-hidden>↗</span>
        </Link>
      </div>
    </aside>
  );
}
