import { ClipboardList, Handshake, ShieldCheck } from 'lucide-react';
import {
  Closing,
  PageHead,
  PhotoStory,
  Steps,
} from '@/components/marketing/Sections';
import { AudienceLinks } from '@/components/marketing/AudienceLinks';

export default function AboutPageClient() {
  return (
    <div data-theme='mint-editorial'>
      <PageHead
        photo='street'
        eyebrow='About Mintenance'
        title='Better care for the places we call home.'
        description='We started Mintenance in Manchester in 2025 to bring the people who look after a property into the same conversation.'
      />
      <AudienceLinks />
      <PhotoStory
        photo='visit'
        eyebrow='Why we built it'
        title='A repair is rarely just one phone call.'
        description='There’s a photo on someone’s phone, a quote in an inbox and a visit someone needs to arrange. Mintenance keeps those details with the job, so the people doing the work and the people waiting for it can follow along.'
        primary={{ href: '/how-it-works', label: 'See how it works' }}
      />
      <Steps
        mint
        eyebrow='Our approach'
        title='What we put first.'
        items={[
          {
            icon: ClipboardList,
            title: 'A useful property record',
            description:
              'An address connects the original report, agreed work and completion evidence.',
          },
          {
            icon: Handshake,
            title: 'Written agreements',
            description:
              'Both sides can check the scope and price before work starts.',
          },
          {
            icon: ShieldCheck,
            title: 'Support when it matters',
            description:
              'If something goes wrong, a support team can review the conversation and job evidence.',
          },
        ]}
      />
      <Closing
        title='Have a question for the team?'
        primary={{ href: '/contact', label: 'Get in touch' }}
        secondary={{ href: '/help', label: 'Help centre' }}
      />
    </div>
  );
}
