import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Plus, type LucideIcon } from 'lucide-react';
import { Actions, type Story } from './PropertyHero';
import s from './property.module.css';

type Section = { eyebrow: string; title: string; description?: string };
type ActionPair = { primary: Story['primary']; secondary?: Story['secondary'] };
export function PageHead({
  eyebrow,
  title,
  description,
  photo,
  children,
}: Section & { photo?: Story['photo']; children?: React.ReactNode }) {
  return (
    <header data-theme='mint-editorial' className={s.pageHead}>
      <div className={s.wrap}>
        <div>
          <p className={s.kicker}>{eyebrow}</p>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
          {children}
        </div>
        {photo && (
          <figure>
            <Image
              alt=''
              src={'/media/landing/' + photo + '.webp'}
              fill
              preload
              unoptimized
              sizes='(max-width:850px) 100vw, 33vw'
            />
          </figure>
        )}
      </div>
    </header>
  );
}
export function Steps({
  eyebrow,
  title,
  description,
  items,
  mint = false,
  more,
}: Section & {
  items: { title: string; description: string; icon: LucideIcon }[];
  mint?: boolean;
  more?: Story['primary'];
}) {
  return (
    <section className={s.section} data-mint={mint}>
      <div className={s.wrap}>
        <p className={s.kicker}>{eyebrow}</p>
        <h2>{title}</h2>
        {description && <p className={s.sub}>{description}</p>}
        <ol className={s.steps}>
          {items.map(({ icon: Icon, title, description }, i) => (
            <li key={title}>
              <span aria-hidden>0{i + 1}</span>
              <Icon size={36} aria-hidden />
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
        {more && (
          <Link className={s.textLink} href={more.href}>
            {more.label} <ArrowRight size={18} aria-hidden />
          </Link>
        )}
      </div>
    </section>
  );
}
export function PhotoStory({
  photo,
  eyebrow,
  title,
  description,
  ...actions
}: Section & ActionPair & { photo: Story['photo'] }) {
  return (
    <section className={s.split}>
      <figure>
        <Image
          src={'/media/landing/' + photo + '.webp'}
          alt=''
          fill
          sizes='(max-width:850px) 100vw, 50vw'
        />
      </figure>
      <div>
        <p className={s.kicker}>{eyebrow}</p>
        <h2>{title}</h2>
        <p>{description}</p>
        <Actions {...actions} />
      </div>
    </section>
  );
}
export function Closing({
  title,
  description,
  ...actions
}: Omit<Section, 'eyebrow'> & ActionPair) {
  return (
    <section className={s.closing}>
      <div className={s.wrap}>
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <Actions {...actions} />
      </div>
    </section>
  );
}
export function Questions({ items }: { items: { q: string; a: string }[] }) {
  return (
    <section className={s.section} data-mint>
      <div className={s.wrap + ' ' + s.faq}>
        <div>
          <p className={s.kicker}>FAQs</p>
          <h2>Good to know.</h2>
          <Link className={s.textLink} href='/faq'>
            All questions <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
        <div>
          {items.map(({ q, a }) => (
            <details key={q} name='questions'>
              <summary>
                {q}
                <Plus size={21} aria-hidden />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
