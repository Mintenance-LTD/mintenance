import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { EmailService } from '@/lib/email-service';

const subscribeSchema = z.object({
  email: z.string().email('Invalid email address'),
});

/**
 * POST /api/newsletter
 * Subscribe email to newsletter and send welcome email via Brevo.
 *
 * Saves to Supabase table `public.newsletter_subscriptions`.
 */
export const POST = withApiHandler(
  { auth: false, rateLimit: { maxRequests: 10, windowMs: 60_000 } },
  async (request) => {
    const body = await request.json();
    const parsed = subscribeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Invalid email address',
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { email } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    const accepted = () =>
      NextResponse.json({
        message: 'Request received. Existing opt-outs will be respected.',
      });
    try {
      // The unique address constraint, not a check-then-update race, protects
      // an earlier opt-out. Re-enrolment requires verified mailbox ownership.
      const { data, error } = await serverSupabase
        .from('newsletter_subscriptions')
        .insert({ email: normalizedEmail, source: 'footer', is_active: true })
        .select('unsubscribe_token')
        .single();
      if (error?.code === '23505') return accepted();
      if (error || !data) throw new Error('Subscription unavailable');
      if (data.unsubscribe_token) {
        EmailService.sendNewsletterWelcomeEmail(
          normalizedEmail,
          data.unsubscribe_token
        ).catch(() =>
          logger.error('Newsletter welcome email unavailable', {
            service: 'newsletter',
          })
        );
      } else {
        logger.error('Newsletter unsubscribe token unavailable', {
          service: 'newsletter',
        });
      }
      return accepted();
    } catch {
      logger.error('Newsletter subscription unavailable', {
        service: 'newsletter',
      });
      return NextResponse.json(
        { error: 'Unable to subscribe right now. Please try again later.' },
        { status: 503 }
      );
    }
  }
);
