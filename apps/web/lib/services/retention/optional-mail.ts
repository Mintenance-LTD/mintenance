import { serverSupabase as db } from '@/lib/api/supabaseServer';
import { EmailService, type EmailSendOutcome } from '@/lib/email-service';
import { logger } from '@mintenance/shared';
import { NotificationService } from '../notifications/NotificationService';
import { hasMarketplaceVerification } from '../jobs/marketplace-privacy';
import {
  loadPreferences,
  isTypeDisabled,
  isInQuietHours,
} from '../notifications/NotificationPreferenceResolver';

type Campaign = 'anniversary' | 'job_digest';
type Candidate = {
  id: string;
  first_name: string | null;
  created_at: string;
  rating: number | null;
  total_jobs_completed: number | null;
};
type Letter = {
  subject: string;
  html: string;
  title: string;
  message: string;
  actionUrl: string;
};
type Compose = (person: Candidate) => Promise<Letter | null>;

async function recipient(id: string, campaign: Campaign) {
  const [settings, profile, email, auth, consent] = await Promise.all([
    loadPreferences(id),
    db
      .from('profiles')
      .select(
        'role,deleted_at,notification_preferences,admin_verified,verification_status,onboarding_completed'
      )
      .eq('id', id)
      .maybeSingle(),
    db
      .from('email_preferences')
      .select('email,unsubscribed_all,marketing,job_updates,unsubscribe_token')
      .eq('user_id', id)
      .maybeSingle(),
    db.auth.admin.getUserById(id),
    db
      .from('user_preferences')
      .select('gdpr_preferences')
      .eq('user_id', id)
      .maybeSingle(),
  ]);
  if (profile.error || email.error || auth.error || consent.error)
    throw new Error('Recipient unavailable');
  const person = profile.data;
  const legacy = person?.notification_preferences;
  const options = email.data;
  const account = auth.data.user;
  if (
    !person ||
    person.deleted_at ||
    person.role !== 'contractor' ||
    !settings.email_enabled ||
    isTypeDisabled(settings, campaign) ||
    isInQuietHours(settings) ||
    consent.data?.gdpr_preferences?.marketing !== true ||
    legacy?.emailEnabled === false ||
    legacy?.marketingEmails !== true ||
    legacy?.promotionalEmails === false ||
    !options?.unsubscribe_token ||
    options.unsubscribed_all !== false ||
    options.marketing !== true ||
    !account?.email ||
    options.email?.trim().toLowerCase() !==
      account.email.trim().toLowerCase() ||
    !account.email_confirmed_at ||
    account.id !== id ||
    (account.banned_until && Date.parse(account.banned_until) > Date.now()) ||
    (campaign === 'job_digest' &&
      (!person.onboarding_completed ||
        !hasMarketplaceVerification(person) ||
        options.job_updates !== true ||
        legacy.weeklyDigest === false ||
        legacy.newJobs === false))
  )
    return null;
  return {
    to: account.email,
    token: options.unsubscribe_token,
    inApp: settings.in_app_enabled,
  };
}

async function deliver(
  person: Candidate,
  campaign: Campaign,
  period: string,
  compose: Compose
): Promise<EmailSendOutcome | 'skipped'> {
  const key = { user_id: person.id, campaign, period_start: period };
  const { error } = await db.from('optional_mail_deliveries').insert(key);
  if (error?.code === '23505') return 'skipped';
  if (error) throw new Error('Delivery claim unavailable');
  let status: EmailSendOutcome | 'suppressed' = 'failed';
  let attempted = false;
  try {
    const letter = await compose(person);
    // Re-read all suppression signals after queue selection.
    const target = letter && (await recipient(person.id, campaign));
    if (!target || !letter) {
      status = 'suppressed';
      return 'skipped';
    }
    const html = letter.html.replace(
      '</body>',
      () => EmailService.getUnsubscribeFooter(target.token) + '</body>'
    );
    attempted = true;
    status = await EmailService.sendEmailWithOutcome({
      to: target.to,
      html,
      subject: letter.subject,
      timeoutMs: 6000,
    });
    if (status === 'sent' && target.inApp) {
      try {
        await NotificationService.createNotification({
          userId: person.id,
          title: letter.title,
          message: letter.message,
          actionUrl: letter.actionUrl,
          type: campaign,
          inAppOnly: true,
        });
      } catch {
        logger.warn('Optional in-app copy unavailable', { campaign });
      }
    }
    return status;
  } catch {
    status = attempted ? 'unknown' : 'failed';
    return status;
  } finally {
    try {
      const checkpoint = await db
        .from('optional_mail_deliveries')
        .update({ status })
        .match(key)
        .eq('status', 'sending')
        .select('user_id')
        .single();
      if (checkpoint.error || !checkpoint.data)
        throw new Error('Checkpoint incomplete');
    } catch {
      logger.error('Optional mail checkpoint requires review', {
        campaign,
        period,
        userId: person.id,
      });
    }
  }
}

export async function runOptionalMail(campaign: Campaign, compose: Compose) {
  const counters = {
    sent: 0,
    failed: 0,
    skipped: 0,
    unknown: 0,
    retryable: 0,
    evaluated: 0,
  };
  if (process.env.OPTIONAL_CONTRACTOR_MAIL_ENABLED !== 'true')
    return { ...counters, paused: true };
  const start = new Date();
  if (campaign === 'job_digest')
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const period = start.toISOString().slice(0, 10);
  const started = Date.now();
  let cursor: string | null = null;
  for (;;) {
    const page: { data: Candidate[] | null; error: unknown } = await db.rpc(
      'optional_mail_candidates',
      {
        p_campaign: campaign,
        p_period: period,
        p_after: cursor,
        p_early_access: process.env.EARLY_ACCESS_ENABLED !== 'false',
      }
    );
    if (page.error || !page.data)
      throw new Error('Optional mail candidates unavailable');
    if (!page.data.length) break;
    for (let index = 0; index < page.data.length; index += 4) {
      const batch: Candidate[] = page.data.slice(index, index + 4);
      if (!batch.every((p, i) => p.id > (i ? batch[i - 1].id : (cursor ?? ''))))
        throw new Error('Invalid mail page order');
      const outcomes = await Promise.allSettled(
        batch.map((p) => deliver(p, campaign, period, compose))
      );
      for (const result of outcomes) {
        counters.evaluated++;
        if (result.status === 'rejected') counters.failed++;
        else counters[result.value]++;
      }
      cursor = batch[batch.length - 1].id;
    }
  }
  logger.info('Optional mail run complete', {
    campaign,
    period,
    ...counters,
    durationMs: Date.now() - started,
  });
  return counters;
}
