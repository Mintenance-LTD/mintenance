'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import s from './footer.module.css';
import { ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { useCSRF } from '@/lib/hooks/useCSRF';

const navigation = {
  homeowners: [
    { name: 'Post your first job', href: '/register?role=homeowner' },
    { name: 'Homeowner demo', href: '/for-homeowners#demo-homeowner' },
    { name: 'How it works', href: '/how-it-works' },
    { name: 'Pricing', href: '/pricing' },
    { name: 'Mint AI', href: '/try-mint-ai' },
  ],
  contractors: [
    { name: 'Find contractors', href: '/contractors' },
    { name: 'Join as a pro', href: '/for-contractors' },
    { name: 'See the job map', href: '/for-contractors#demo-local-work' },
    { name: 'Business tools demo', href: '/for-contractors#demo-business' },
    { name: 'Resources', href: '/resources' },
    { name: 'Verification', href: '/verification' },
  ],
  company: [
    { name: 'About us', href: '/about' },
    { name: 'Agency demo', href: '/contact?category=agency-demo' },
    { name: 'For letting agents', href: '/for-letting-agents' },
    { name: 'Blog', href: '/blog' },
    { name: 'Contact', href: '/contact' },
  ],
  support: [
    { name: 'Help centre', href: '/help' },
    { name: 'FAQs', href: '/faq' },
    { name: 'Safety', href: '/safety' },
    { name: 'Agreements explained', href: '/how-it-works#demo-agreements' },
    { name: 'Video tours', href: '/learn' },
  ],
};

// lucide-react removed its deprecated brand icons (Facebook/Twitter/
// Instagram/Linkedin) — these are the same Feather-derived paths inlined
// locally, matching lucide's 24x24 stroke-icon conventions so they render
// identically to the old imports.
type BrandIconProps = React.SVGProps<SVGSVGElement>;

function brandIcon(children: React.ReactNode) {
  return function BrandIcon(props: BrandIconProps) {
    return (
      <svg
        xmlns='http://www.w3.org/2000/svg'
        viewBox='0 0 24 24'
        width={24}
        height={24}
        fill='none'
        stroke='currentColor'
        strokeWidth={2}
        strokeLinecap='round'
        strokeLinejoin='round'
        {...props}
      >
        {children}
      </svg>
    );
  };
}

const FacebookIcon = brandIcon(
  <path d='M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z' />
);
const TwitterIcon = brandIcon(
  <path d='M23 3a10.9 10.9 0 0 1-3.14 1.53 4.48 4.48 0 0 0-7.86 3v1A10.66 10.66 0 0 1 3 4s-4 9 5 13a11.64 11.64 0 0 1-7 2c9 5 20 0 20-11.5a4.5 4.5 0 0 0-.08-.83A7.72 7.72 0 0 0 23 3z' />
);
const InstagramIcon = brandIcon(
  <>
    <rect x='2' y='2' width='20' height='20' rx='5' ry='5' />
    <path d='M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z' />
    <line x1='17.5' y1='6.5' x2='17.51' y2='6.5' />
  </>
);
const LinkedinIcon = brandIcon(
  <>
    <path d='M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-8h4v1a6 6 0 0 1 2-1z' />
    <rect x='2' y='9' width='4' height='12' />
    <circle cx='4' cy='4' r='2' />
  </>
);

const socialLinks = [
  {
    name: 'Facebook',
    icon: FacebookIcon,
    href: 'https://facebook.com/mintenance',
  },
  {
    name: 'Twitter',
    icon: TwitterIcon,
    href: 'https://twitter.com/mintenance',
  },
  {
    name: 'Instagram',
    icon: InstagramIcon,
    href: 'https://www.instagram.com/mintenanceltd/',
  },
  {
    name: 'LinkedIn',
    icon: LinkedinIcon,
    href: 'https://linkedin.com/company/mintenance',
  },
];

const COLUMNS: { heading: string; links: { name: string; href: string }[] }[] =
  [
    { heading: 'Homeowners', links: navigation.homeowners },
    { heading: 'Contractors', links: navigation.contractors },
    { heading: 'Company', links: navigation.company },
    { heading: 'Support', links: navigation.support },
  ];

export function Footer2025() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [emailError, setEmailError] = useState('');
  const { getCsrfHeaders } = useCSRF();

  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email || !email.includes('@')) {
      const errorMsg = 'Please enter a valid email address';
      setEmailError(errorMsg);
      toast.error(errorMsg);
      return;
    }

    setEmailError('');
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/newsletter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to subscribe');
      }

      setSubscribed(true);
      setEmail('');
    } catch (error) {
      const errorMsg =
        error instanceof Error
          ? error.message
          : 'Failed to subscribe. Please try again.';
      setEmailError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <footer className={s.footer} data-theme='mint-editorial'>
      <div className={s.wrap}>
        <div className={s.top}>
          <div className={s.identity}>
            <Link href='/' className={s.logo}>
              <Image
                width={34}
                height={34}
                alt=''
                src='/assets/logo-mark.png'
                unoptimized
              />
              Mintenance
            </Link>
            <p>
              Property care for UK homeowners, letting agents and contractors.
            </p>
            <form onSubmit={handleNewsletterSubmit}>
              <label htmlFor='newsletter-email'>Get occasional updates</label>
              <div className={s.field}>
                <input
                  type='email'
                  id='newsletter-email'
                  autoComplete='email'
                  placeholder='Email address'
                  required
                  value={email}
                  onChange={(e) => {
                    setSubscribed(false);
                    setEmail(e.target.value);
                    setEmailError('');
                  }}
                  disabled={isSubmitting}
                  aria-invalid={!!emailError}
                  aria-describedby={emailError ? 'newsletter-error' : undefined}
                />
                <button
                  type='submit'
                  aria-label={
                    isSubmitting ? 'Subscribing' : 'Subscribe to newsletter'
                  }
                  disabled={isSubmitting}
                >
                  <ArrowRight size={18} aria-hidden />
                </button>
              </div>
              {subscribed && (
                <p role='status'>
                  Request received. If you previously opted out, contact
                  support@mintenance.co.uk to confirm you want to rejoin.
                </p>
              )}
              {emailError && (
                <p id='newsletter-error' role='alert'>
                  {emailError}
                </p>
              )}
            </form>
          </div>
          {COLUMNS.map(({ heading, links }) => (
            <div key={heading} className={s.column}>
              <h2>{heading}</h2>
              {links.map(({ href, name }) => {
                const FooterLink = href.includes('#demo-') ? 'a' : Link;
                return (
                  <FooterLink key={href} href={href}>
                    {name}
                  </FooterLink>
                );
              })}
            </div>
          ))}
        </div>
        <div className={s.base}>
          <span>© {new Date().getFullYear()} Mintenance</span>
          <div>
            <Link href='/terms'>Terms</Link>
            <Link href='/privacy'>Privacy</Link>
            <Link href='/cookies'>Cookies</Link>
            <Link href='/accessibility'>Accessibility</Link>
          </div>
          <div>
            {socialLinks.map(({ icon: Icon, name, href }) => (
              <a
                href={href}
                key={name}
                aria-label={'Follow us on ' + name}
                rel='noopener noreferrer'
                target='_blank'
              >
                <Icon width={18} height={18} aria-hidden />
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
