import { getAppUrl } from '@/lib/env';
import { EmailService } from '@/lib/email-service';
import { escapeHtml } from '@/lib/email-templates/shared';
import { ServiceUnavailableError } from '@/lib/errors/api-error';

// Never trust the request Host header with an invitation token. A preview
// can inherit production NEXT_PUBLIC_APP_URL, so use its deployment URL.
export function workspaceInviteUrl(requestOrigin: string) {
  const preview = process.env.VERCEL_ENV === 'preview';
  const host = process.env.VERCEL_URL;
  if (preview && !host?.match(/^[a-z0-9-]+\.vercel\.app$/i))
    throw new ServiceUnavailableError('Workspace invitation link');
  const url = new URL(
    '/accept-invite',
    preview ? 'https://' + host : getAppUrl()
  );
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (
    (!preview && url.origin !== requestOrigin) ||
    (!local && url.protocol !== 'https:')
  )
    throw new ServiceUnavailableError('Workspace invitation link');
  return url;
}

export async function sendWorkspaceInvitation(
  to: string,
  name: string,
  role: string,
  url: URL,
  token: string
) {
  url.searchParams.set('token', token);
  const title = 'Invitation to a Mintenance Agency workspace';
  const message =
    'You’ve been invited to join ' +
    name +
    ' as ' +
    (role === 'owner' ? 'an ' : 'a ') +
    role.replace(/_/g, ' ') +
    '.';
  const instructions =
    'Sign in with the email address that received this invitation to review it. Joining does not start a subscription or charge you.';
  return EmailService.sendEmail({
    to,
    subject: title,
    html:
      '<h1>' +
      title +
      '</h1><p>' +
      escapeHtml(message) +
      '</p><p>' +
      instructions +
      '</p><p><a href="' +
      escapeHtml(url.href) +
      '">Review invitation</a></p>',
    text: [title, message, instructions, url.href].join('\n\n'),
  });
}
