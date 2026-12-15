import Link from 'next/link';
import {
  ArrowUpRight,
  FileText,
  FolderOpen,
  MessageSquare,
  Users,
  Wrench,
  Share2,
} from 'lucide-react';
import { HandoverChecklist } from './HandoverChecklist';

export const metadata = {
  title: 'Job resources | Mintenance',
  robots: { index: false, follow: false },
};

const links = [
  { href: 'quotes/create', icon: FileText, title: 'Create a quote' },
  { href: 'documents', icon: FolderOpen, title: 'Job documents' },
  { href: 'tools', icon: Wrench, title: 'Tools and equipment' },
  { href: 'customers', icon: Users, title: 'Customer records' },
  { href: 'messages', icon: MessageSquare, title: 'Messages' },
  { href: 'social', icon: Share2, title: 'Share your profile' },
];

export default function ResourcesPage() {
  return (
    <div className='mx-auto max-w-5xl p-4 sm:p-8'>
      <h1 className='text-3xl font-bold tracking-tight'>Job resources</h1>
      <p className='mt-2 mb-6 text-slate-700'>
        Prepare for a visit and keep track of the handover before you leave.
      </p>
      <div className='grid items-start gap-5 xl:grid-cols-[3fr_2fr]'>
        <HandoverChecklist />
        <nav
          aria-label='Job tools'
          className='divide-y divide-slate-200 rounded-2xl border border-emerald-900/15 bg-white px-5'
        >
          {links.map(({ href, icon: Icon, title }) => (
            <Link
              key={href}
              href={'/contractor/' + href}
              className='flex items-center gap-3 py-4 text-sm font-semibold text-teal-900 hover:underline'
            >
              <Icon aria-hidden size={18} />
              {title}
              <ArrowUpRight aria-hidden size={16} className='ml-auto' />
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
