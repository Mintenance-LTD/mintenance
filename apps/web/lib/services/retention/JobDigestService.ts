import { serverSupabase } from '@/lib/api/supabaseServer';
import { escapeHtml } from '@/lib/email-templates';
import { runOptionalMail } from './optional-mail';
import { visibleMarketplaceBudget } from '../jobs/marketplace-privacy';
/** Max jobs to show per contractor in the digest */
const MAX_JOBS_IN_DIGEST = 5;

const BASE_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://www.mintenance.co.uk';

interface OpenJob {
  id: string;
  title: string;
  show_budget_to_contractors: boolean | null;
  category: string;
  budget_min: number | null;
  budget_max: number | null;
  urgency: string | null;
  created_at: string;
}

function formatBudget(min: number | null, max: number | null): string {
  if (min && max) return `£${min.toFixed(0)}–£${max.toFixed(0)}`;
  if (min) return `From £${min.toFixed(0)}`;
  if (max) return `Up to £${max.toFixed(0)}`;
  return 'Budget on request';
}

function urgencyBadge(urgency: string | null): string {
  if (!urgency || urgency === 'low') return '';
  const colours: Record<string, string> = {
    medium: '#f59e0b',
    high: '#ef4444',
    emergency: '#7f1d1d',
  };
  const colour = colours[urgency] || '#6b7280';
  return `<span style="background:${colour};color:white;font-size:10px;padding:2px 6px;border-radius:4px;text-transform:uppercase;vertical-align:middle;margin-left:6px;">${escapeHtml(urgency)}</span>`;
}

function buildJobRows(jobs: OpenJob[]): string {
  return jobs
    .map(
      (job) => `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; vertical-align: top;">
          <a href="${BASE_URL}/contractor/bid/${encodeURIComponent(job.id)}"
             style="font-weight: 600; color: #0F172A; text-decoration: none; font-size: 14px;">
            ${escapeHtml(job.title)}${urgencyBadge(job.urgency)}
          </a>
          <div style="font-size: 12px; color: #6b7280; margin-top: 2px;">
            ${escapeHtml(job.category || 'General')} &bull; ${formatBudget(visibleMarketplaceBudget(job.show_budget_to_contractors, job.budget_min), visibleMarketplaceBudget(job.show_budget_to_contractors, job.budget_max))}
          </div>
        </td>
        <td style="padding: 12px 0 12px 16px; border-bottom: 1px solid #f3f4f6; vertical-align: top; white-space: nowrap;">
          <a href="${BASE_URL}/contractor/bid/${encodeURIComponent(job.id)}"
             style="display:inline-block;padding:6px 14px;background:#0F172A;color:white;text-decoration:none;border-radius:4px;font-size:12px;font-weight:600;">
            Bid Now
          </a>
        </td>
      </tr>`
    )
    .join('');
}

function buildDigestHtml(firstName: string, jobs: OpenJob[]): string {
  const jobRows = buildJobRows(jobs);
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #0F172A; color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { background: #ffffff; padding: 30px; border: 1px solid #e5e7eb; }
    .button { display: inline-block; padding: 12px 24px; background: #0F172A; color: white; text-decoration: none; border-radius: 6px; margin: 20px 0; }
    .footer { background: #f8fafc; padding: 20px; text-align: center; font-size: 12px; color: #6b7280; border-radius: 0 0 8px 8px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1 style="margin:0;font-size:22px;">This Week's Job Opportunities</h1>
      <p style="margin:8px 0 0;opacity:0.85;font-size:14px;">Jobs matching your skills, ready for your bid</p>
    </div>
    <div class="content">
      <p>Hi ${firstName},</p>
      <p>Here are the latest jobs posted this week that match your skills. Be among the first to bid for the best chance of winning.</p>

      <table style="width:100%;border-collapse:collapse;margin:16px 0;">
        <tbody>
          ${jobRows}
        </tbody>
      </table>


      <p style="margin-top:24px;">
        <a href="${BASE_URL}/contractor/jobs" class="button">Browse All Open Jobs</a>
      </p>
    </div>
    <div class="footer">
      <p>© ${new Date().getFullYear()} Mintenance. All rights reserved.</p>
      <p>Questions? <a href="mailto:support@mintenance.co.uk" style="color: #6b7280;">support@mintenance.co.uk</a></p>
    </div>
  </div>
</body>
</html>`;
}

export class JobDigestService {
  static async sendWeeklyDigests() {
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    return runOptionalMail('job_digest', async (person) => {
      const { data: skills, error: skillError } = await serverSupabase
        .from('contractor_skills')
        .select('skill_name')
        .eq('contractor_id', person.id);
      if (skillError || !skills) throw new Error('Skills unavailable');
      const categories = skills
        .map((s) => s.skill_name?.trim().toLowerCase())
        .filter(Boolean);
      if (!categories.length) return null;
      const { data, error } = await serverSupabase
        .from('jobs')
        .select(
          'id,title,category,budget_min,budget_max,show_budget_to_contractors,urgency,created_at'
        )
        .eq('status', 'posted')
        .is('deleted_at', null)
        .is('archived_at', null)
        .is('contractor_id', null)
        .in('category', categories)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(MAX_JOBS_IN_DIGEST);
      if (error || !data) throw new Error('Job digest unavailable');
      if (!data.length) return null;
      const subject = `${data.length} new job${data.length > 1 ? 's' : ''} matching your skills this week`;
      return {
        subject,
        html: buildDigestHtml(escapeHtml(person.first_name || 'there'), data),
        title: 'Weekly job digest',
        message: subject,
        actionUrl: '/contractor/jobs',
      };
    });
  }
}
