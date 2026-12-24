import { escapeHtml } from '@/lib/email-templates';
import { runOptionalMail } from './optional-mail';
const BASE_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://www.mintenance.co.uk';

interface AnniversaryContractor {
  id: string;
  first_name: string;
  total_jobs_completed: number;
  rating: number | null;
  years: number;
}

function buildAnniversaryHtml(contractor: AnniversaryContractor): string {
  const yearsLabel =
    contractor.years === 1 ? '1 year' : `${contractor.years} years`;
  const ratingLine = contractor.rating
    ? `<li>⭐ <strong>${contractor.rating.toFixed(1)}</strong> average rating from your clients</li>`
    : '';
  const jobsLine =
    contractor.total_jobs_completed > 0
      ? `<li>🔨 <strong>${contractor.total_jobs_completed}</strong> jobs completed on Mintenance</li>`
      : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: linear-gradient(135deg, #0F172A 0%, #1e3a5f 100%); color: white; padding: 40px 30px; text-align: center; border-radius: 8px 8px 0 0; }
    .header h1 { margin: 0 0 8px 0; font-size: 28px; }
    .header p { margin: 0; opacity: 0.85; font-size: 16px; }
    .content { background: #ffffff; padding: 30px; border: 1px solid #e5e7eb; }
    .stats { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 20px; margin: 20px 0; }
    .stats ul { margin: 8px 0 0 0; padding-left: 0; list-style: none; }
    .stats li { padding: 4px 0; font-size: 15px; }
    .button { display: inline-block; padding: 12px 24px; background: #0F172A; color: white; text-decoration: none; border-radius: 6px; margin: 20px 0; }
    .footer { background: #f8fafc; padding: 20px; text-align: center; font-size: 12px; color: #6b7280; border-radius: 0 0 8px 8px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🎂 Happy ${yearsLabel} Anniversary!</h1>
      <p>Thank you for being part of Mintenance</p>
    </div>
    <div class="content">
      <p>Hi ${contractor.first_name},</p>
      <p>It's been <strong>${yearsLabel}</strong> since you joined Mintenance — and what a journey it's been! Thank you for your hard work, professionalism, and for being one of the contractors that homeowners trust.</p>
      ${
        ratingLine || jobsLine
          ? `
      <div class="stats">
        <strong>Your ${yearsLabel} on Mintenance:</strong>
        <ul>
          ${jobsLine}
          ${ratingLine}
        </ul>
      </div>`
          : ''
      }
      <p>We're proud to have you in our community. Here's to many more successful jobs ahead!</p>
      <a href="${BASE_URL}/contractor/dashboard" class="button">View Your Dashboard</a>
    </div>
    <div class="footer">
      <p>© ${new Date().getFullYear()} Mintenance. All rights reserved.</p>
      <p>Questions? <a href="mailto:support@mintenance.co.uk" style="color: #6b7280;">support@mintenance.co.uk</a></p>
    </div>
  </div>
</body>
</html>`;
}

export class AnniversaryService {
  static async sendAnniversaryEmails() {
    const year = new Date().getUTCFullYear();
    return runOptionalMail('anniversary', async (person) => {
      const years = year - new Date(person.created_at).getUTCFullYear();
      if (!Number.isFinite(years) || years < 1) return null;
      const subject = `Happy ${years}-year anniversary on Mintenance!`;
      return {
        subject,
        html: buildAnniversaryHtml({
          ...person,
          first_name: escapeHtml(person.first_name || 'there'),
          total_jobs_completed: person.total_jobs_completed ?? 0,
          years,
        }),
        title: subject,
        message: 'Thank you for being part of Mintenance.',
        actionUrl: '/contractor/dashboard',
      };
    });
  }
}
