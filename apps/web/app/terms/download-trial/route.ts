import { trialTerms } from '../subscription-terms';

export function GET() {
  const text = [
    'Mintenance Ltd | Subscription trials and automatic renewal',
    ...trialTerms,
    'Manage your plan at https://www.mintenance.co.uk/homeowner/subscription or https://www.mintenance.co.uk/contractor/subscription',
    'General customer terms at https://www.mintenance.co.uk/terms',
  ].join('\n\n');
  return new Response(text, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition':
        'attachment; filename="mintenance-subscription-trial.txt"',
    },
  });
}
