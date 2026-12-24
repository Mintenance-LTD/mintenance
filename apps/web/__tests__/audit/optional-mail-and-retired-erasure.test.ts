import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  auth: vi.fn(),
  send: vi.fn(),
  notify: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: m.from,
    rpc: m.rpc,
    auth: { admin: { getUserById: m.auth } },
  },
}));
vi.mock('@/lib/email-service', () => ({
  EmailService: {
    sendEmailWithOutcome: m.send,
    getUnsubscribeFooter: (token: string) => 'stop-' + token,
  },
}));
vi.mock('@/lib/services/notifications/NotificationService', () => ({
  NotificationService: { createNotification: m.notify },
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_config: unknown, handler: unknown) => handler,
}));
vi.mock('@mintenance/shared', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { JobDigestService } from '@/lib/services/retention/JobDigestService';
import { AnniversaryService } from '@/lib/services/retention/AnniversaryService';
import { POST as retired } from '@/app/api/gdpr/anonymize-data/route';

const person = {
  id: 'p',
  first_name: '<img>',
  created_at: '2020-01-01',
  rating: 4,
  total_jobs_completed: 5,
};
const preferences = {
  marketing: true,
  unsubscribed_all: false,
  job_updates: true,
  unsubscribe_token: 'token',
  email: 'p@example.test',
};
const job = {
  id: 'j',
  title: '<img>',
  category: 'plumbing',
  show_budget_to_contractors: false,
  budget_min: 23456,
  budget_max: 34567,
};
const claims = new Set<string>();
const jobFilter = vi.fn();
let emails = { ...preferences };
let muted = false;
let jobs = [job];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('OPTIONAL_CONTRACTOR_MAIL_ENABLED', 'true');
  emails = { ...preferences };
  muted = false;
  jobs = [job];
  claims.clear();
  m.rpc.mockImplementation((_rpc, params) => ({
    data: params.p_after ? [] : [person],
  }));
  m.auth.mockImplementation((id) => ({
    data: {
      user: {
        id,
        email: 'p' + '@example.test',
        email_confirmed_at: '2024-01-01',
      },
    },
  }));
  m.send.mockResolvedValue('sent');
  m.from.mockImplementation((table) => {
    const query = {
      select: () => query,
      eq: () => query,
      match: () => query,
      is: (key: string, value: unknown) => {
        jobFilter(key, value);
        return query;
      },
      in: () => query,
      gte: () => query,
      order: () => query,
      limit: () => ({ data: jobs }),
      update: () => query,
      single: () => ({ data: { user_id: 'p' } }),
      insert: ({ user_id }: { user_id: string }) => {
        if (claims.has(user_id)) return { error: { code: '23505' } };
        claims.add(user_id);
        return {};
      },
      maybeSingle: () => ({
        data:
          table === 'email_preferences'
            ? emails
            : table === 'user_preferences'
              ? { gdpr_preferences: { marketing: true } }
              : table === 'profiles'
                ? {
                    role: 'contractor',
                    admin_verified: true,
                    onboarding_completed: true,
                    notification_preferences: { marketingEmails: true },
                  }
                : { email_enabled: true, in_app_enabled: !muted },
      }),
      data: [{ skill_name: 'plumbing' }],
    };
    return query;
  });
});
afterEach(() => vi.unstubAllEnvs());

it('retires anonymisation without reading or editing a shared conversation or dispute', async () => {
  const response = await retired(
    new NextRequest('https://example.test/api/gdpr/anonymize-data', {
      method: 'POST',
    }),
    { params: Promise.resolve({}) }
  );
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({
    privacyNotice: '/privacy',
    code: 'ANONYMIZATION_RETIRED',
  });
  expect(m.from).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
});

it('does not run either campaign by default', async () => {
  vi.stubEnv('OPTIONAL_CONTRACTOR_MAIL_ENABLED', undefined);
  expect(await JobDigestService.sendWeeklyDigests()).toMatchObject({
    paused: true,
  });
  expect(await AnniversaryService.sendAnniversaryEmails()).toMatchObject({
    paused: true,
  });
  expect(m.rpc).not.toHaveBeenCalled();
});
it('re-checks opt-outs after selection and suppresses in-app copies', async () => {
  m.rpc.mockImplementationOnce(() => {
    emails.unsubscribed_all = true;
    return { data: [person] };
  });
  expect(await AnniversaryService.sendAnniversaryEmails()).toMatchObject({
    skipped: 1,
    sent: 0,
  });
  expect(m.send).not.toHaveBeenCalled();
  expect(m.notify).not.toHaveBeenCalled();
});
it('sends only permitted job details with an unsubscribe link, once per period', async () => {
  muted = true;
  expect(await JobDigestService.sendWeeklyDigests()).toMatchObject({ sent: 1 });
  expect(await JobDigestService.sendWeeklyDigests()).toMatchObject({
    skipped: 1,
  });
  expect(m.send).toHaveBeenCalledTimes(1);
  const { html } = m.send.mock.calls[0][0];
  expect(html).not.toMatch(/<img>|23456|34567/);
  expect(html).toContain('stop-token');
  expect(jobFilter).toHaveBeenCalledWith('archived_at', null);
  expect(jobFilter).toHaveBeenCalledWith('deleted_at', null);
  expect(m.notify).not.toHaveBeenCalled();
});
it('skips an empty marketplace', async () => {
  jobs = [];
  expect(await JobDigestService.sendWeeklyDigests()).toMatchObject({
    skipped: 1,
  });
  expect(m.send).not.toHaveBeenCalled();
});
it.each(['unknown', 'failed', 'retryable'])(
  'does not count %s as sent',
  async (outcome) => {
    m.send.mockResolvedValue(outcome);
    expect(await AnniversaryService.sendAnniversaryEmails()).toMatchObject({
      sent: 0,
      [outcome]: 1,
    });
    expect(m.notify).not.toHaveBeenCalled();
  }
);
it('resumes a paged run beyond the previous cap without duplicate delivery', async () => {
  const people = Array.from({ length: 205 }, (_, index) => ({
    ...person,
    id: 'p' + String(index).padStart(4, '0'),
  }));
  let interrupted = false;
  m.rpc.mockImplementation((_name, params) => {
    if (params.p_after && !interrupted) {
      interrupted = true;
      return { error: {}, data: null };
    }
    return {
      data: people.filter((p) => p.id > (params.p_after ?? '')).slice(0, 50),
    };
  });
  await expect(AnniversaryService.sendAnniversaryEmails()).rejects.toThrow();
  await AnniversaryService.sendAnniversaryEmails();
  expect(m.send).toHaveBeenCalledTimes(people.length);
});
