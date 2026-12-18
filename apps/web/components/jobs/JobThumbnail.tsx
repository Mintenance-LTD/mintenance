'use client';
import { useState } from 'react';
import {
  Droplets,
  Zap,
  Trees,
  PaintRoller,
  Wrench,
  Hammer,
  Flame,
  House,
  Sparkles,
  ShieldAlert,
} from 'lucide-react';
import styles from './JobThumbnail.module.css';

function trade(category: string) {
  if (/plumb|drain|tap|pipe|water/.test(category))
    return [Droplets, 'blue'] as const;
  if (/garden|landscap|lawn|tree/.test(category))
    return [Trees, 'green'] as const;
  if (/electri|lighting/.test(category)) return [Zap, 'gold'] as const;
  if (/paint|decorat/.test(category)) return [PaintRoller, 'purple'] as const;
  if (/emergency|urgent/.test(category)) return [ShieldAlert, 'red'] as const;
  if (/heat|boiler|gas/.test(category)) return [Flame, 'red'] as const;
  if (/carpent|joiner|floor/.test(category)) return [Hammer, 'gold'] as const;
  if (/clean/.test(category)) return [Sparkles, 'blue'] as const;
  if (/roof|exterior/.test(category)) return [House, 'purple'] as const;
  return [Wrench, 'green'] as const;
}

export function JobThumbnail({
  category,
  title,
  photo,
  small = false,
}: {
  category?: string;
  title: string;
  photo?: string | null;
  small?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const [Icon, tone] = trade(((category || '') + ' ' + title).toLowerCase());
  return (
    <span
      className={styles.thumb}
      data-tone={tone}
      data-small={small}
      aria-hidden='true'
    >
      {photo && failed !== photo ? (
        // Signed job URLs rotate and can expire between visits.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt='' onError={() => setFailed(photo)} />
      ) : (
        <Icon size={small ? 18 : 28} strokeWidth={1.7} />
      )}
    </span>
  );
}
