import type { Session, User } from '@supabase/supabase-js';

// Pass only the session returned by Auth after setSession has verified the
// token. Never trust claims decoded directly from a request or a URL fragment.
export function hasRecentRecovery(
  session: Session | null,
  user: User,
  now = Date.now()
) {
  if (!session || session.user.id !== user.id) return false;
  try {
    const claims = JSON.parse(
      Buffer.from(session.access_token.split('.')[1], 'base64url').toString(
        'utf8'
      )
    );
    if (claims.sub !== user.id || !Array.isArray(claims.amr)) return false;
    return claims.amr.some(
      (entry: { method?: string; timestamp?: number } | null) => {
        if (
          !entry ||
          typeof entry.timestamp !== 'number' ||
          !Number.isSafeInteger(entry.timestamp)
        )
          return false;
        const verified = entry.timestamp * 1000;
        if (verified > now + 5000 || now - verified > 15 * 60_000) return false;
        if (entry.method === 'recovery') return true;
        // Hosted implicit-link sessions report "otp" for several different
        // flows. Require a corresponding recovery email and reject old OTPs.
        const sent = Date.parse(user.recovery_sent_at ?? '');
        return (
          entry.method === 'otp' &&
          Number.isFinite(sent) &&
          sent <= verified + 999 &&
          verified - sent <= 60 * 60_000
        );
      }
    );
  } catch {
    return false;
  }
}
