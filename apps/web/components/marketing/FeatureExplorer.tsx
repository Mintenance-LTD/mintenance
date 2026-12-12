'use client';
import { useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowUpRight, Minus, Plus, X, ZoomIn } from 'lucide-react';
import type { MarketingFeature } from './MarketingFeaturePage';
import s from './explorer.module.css';
import shared from './property.module.css';

export function FeatureExplorer({
  title,
  features,
}: {
  title: string;
  features: (Omit<MarketingFeature, 'icon'> & { icon: React.ReactNode })[];
}) {
  const [selected, setSelected] = useState(0);
  const [phone, setPhone] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const current = features[selected];
  const showPhone = phone && !!current.mobileScreenshot;
  const src = showPhone ? current.mobileScreenshot! : current.screenshot;
  const alt = showPhone ? current.mobileAlt! : current.screenshotAlt;
  return (
    <section className={shared.section} id='features'>
      <div className={shared.wrap}>
        <p className={shared.kicker}>Inside Mintenance</p>
        <h2>{title}</h2>
        <div className={s.grid}>
          <div className={s.options}>
            {features.map(({ title, description, icon }, i) => (
              <div key={title}>
                <h3>
                  <button
                    type='button'
                    aria-pressed={i === selected}
                    aria-controls='feature-preview'
                    onClick={() => {
                      setSelected(i);
                      setPhone(false);
                    }}
                  >
                    {icon}
                    {title}
                    {i === selected ? (
                      <Minus aria-hidden />
                    ) : (
                      <Plus aria-hidden />
                    )}
                  </button>
                </h3>
                {i === selected && <p>{description}</p>}
              </div>
            ))}
          </div>
          <figure id='feature-preview' className={s.screen}>
            <div className={s.toolbar}>
              <span>Example workspace</span>
              {current.mobileScreenshot && (
                <button type='button' onClick={() => setPhone(!phone)}>
                  View {showPhone ? 'web' : 'mobile'}{' '}
                  <ArrowUpRight size={15} aria-hidden />
                </button>
              )}
            </div>
            <button
              type='button'
              className={s.preview}
              onClick={() => modal.current?.showModal()}
              aria-label={'Enlarge ' + alt}
            >
              <Image
                key={src}
                src={src}
                alt={alt}
                fill
                unoptimized
                sizes='(max-width:900px) 90vw, 48vw'
              />
              <ZoomIn size={22} aria-hidden />
            </button>
            <figcaption aria-live='polite'>{alt}</figcaption>
          </figure>
        </div>
        <dialog ref={modal} aria-label={alt} className={s.dialog}>
          <button
            type='button'
            aria-label='Close preview'
            onClick={() => modal.current?.close()}
          >
            <X aria-hidden />
          </button>
          <Image alt={alt} src={src} width={1440} height={900} unoptimized />
        </dialog>
      </div>
    </section>
  );
}
