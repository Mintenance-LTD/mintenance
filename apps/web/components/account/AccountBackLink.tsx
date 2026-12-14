import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
export function AccountBackLink({
  href,
  label = 'Back to dashboard',
}: {
  href: string;
  label?: string;
}) {
  return (
    <Link
      href={href}
      className='mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-[var(--me-brand,#176854)] hover:underline focus-visible:outline-2'
    >
      <ArrowLeft size={17} aria-hidden />
      {label}
    </Link>
  );
}
