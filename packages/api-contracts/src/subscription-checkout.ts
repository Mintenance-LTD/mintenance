import { z } from 'zod';

// An opaque local row ID locates a checkout. The server must still verify the
// authenticated owner, provider subscription and current invoice on every read.
export const subscriptionReference = z.string().uuid();

export const subscriptionCheckoutSchema = z.object({
  invoiceId: z.string().min(1),
  clientSecret: z.string().min(1),
  plan: z.enum(['Professional', 'Business', 'Landlord', 'Agency']),
  interval: z.enum(['month', 'year']),
  duePence: z.number().int().positive(),
  taxPence: z.number().int(),
  recurringPence: z.number().int().positive(),
  renewsAt: z.number().int().positive(),
  adjustment: z.boolean(),
});
export type SubscriptionCheckout = z.infer<typeof subscriptionCheckoutSchema>;

export const planChangeSchema = subscriptionCheckoutSchema
  .omit({ invoiceId: true, clientSecret: true, adjustment: true })
  .extend({
    duePence: z.number().int().nonnegative(),
    prorationDate: z.number().int().positive(),
    priceId: z.string().min(1).max(128),
    itemId: z.string().min(1).max(128),
  });
export type PlanChange = z.infer<typeof planChangeSchema>;
export function planChangeText(quote: PlanChange) {
  const money = (amount: number) => '£' + (amount / 100).toFixed(2);
  const date = new Date(quote.renewsAt * 1000).toLocaleDateString('en-GB', {
    timeZone: 'Europe/London',
  });
  return [
    quote.plan +
      ' plan. Confirming authorises a charge of ' +
      money(quote.duePence) +
      ' now to your saved card, including adjustments. Invoice tax ' +
      money(quote.taxPence) +
      '.',
    'Renews automatically at ' +
      money(quote.recurringPence) +
      ' per ' +
      quote.interval +
      ' from ' +
      date +
      '. Cancel renewal in subscription settings before that date.',
    quote.interval === 'year'
      ? 'Annual plans include a 30-day money-back guarantee. Request a refund from Support.'
      : 'Contact Support for refund requests.',
  ].join('\n');
}

export const savedCardSchema = z.object({
  type: z.literal('card').default('card'),
  created: z.number().int().nonnegative().optional(),
  id: z.string().min(1),
  isDefault: z.boolean(),
  card: z.object({
    brand: z.string().min(1),
    last4: z.string().regex(/^\d{4}$/),
    expMonth: z.number().int().min(1).max(12),
    expYear: z.number().int().min(2000),
  }),
});
export const savedCardsResponse = z.object({
  defaultPaymentMethodId: z.string().nullish(),
  paymentMethods: z.array(savedCardSchema),
});
