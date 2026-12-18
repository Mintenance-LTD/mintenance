import bcrypt from 'bcryptjs';
import { checkPasswordBreach, PasswordValidator } from '@mintenance/auth';
import { serverSupabase } from '@/lib/api/supabaseServer';
import {
  BadRequestError,
  ServiceUnavailableError,
} from '@/lib/errors/api-error';

type Target =
  { email: string; userId?: never } | { userId: string; email?: never };

export function validatePasswordEncoding(password: string) {
  // Do not check one value and persist a truncated or differently encoded one.
  if (
    Buffer.byteLength(password, 'utf8') > 72 ||
    password.includes('\0') ||
    Buffer.from(password).toString('utf8') !== password
  ) {
    throw new BadRequestError(
      'Use a password of at most 72 UTF-8 bytes without invalid characters.'
    );
  }
}
async function requireCleanPassword(password: string) {
  validatePasswordEncoding(password);
  const validation = PasswordValidator.validate(password, {
    minLength: 8,
    maxLength: 72,
    requireUppercase: true,
    requireLowercase: true,
    requireNumbers: true,
    requireSpecialChars: true,
  });
  if (!validation.isValid)
    throw new BadRequestError(validation.errors.join(', '));
  const result = await checkPasswordBreach(password);
  if (result?.checked !== true || typeof result.isBreached !== 'boolean') {
    throw new ServiceUnavailableError('Password security check');
  }
  if (result.isBreached) {
    throw new BadRequestError(
      'This password has appeared in a data breach. Please choose a different password.'
    );
  }
}

// Only a positive policy decision can choose the compatibility path. Never
// switch to it on an RPC error, invalid ticket, or unavailable strict guard.
export async function approvePasswordWrite(password: string, target: Target) {
  await requireCleanPassword(password);
  try {
    const policy = await serverSupabase.rpc('password_write_mode');
    if (policy.error) throw new Error();
    if (policy.data === 'compatibility')
      return { mode: 'compatibility' } as const;
    if (policy.data !== 'strict') throw new Error();
    const verifier = (await bcrypt.hash(password, 12)).replace(
      /^\$2b\$/,
      '$2a$'
    );
    const { data, error } = await serverSupabase.rpc(
      'prepare_checked_password',
      {
        p_email: target.email ?? null,
        p_user_id: target.userId ?? null,
        p_verifier: verifier,
      }
    );
    if (!error && typeof data === 'string' && /^Mw1![a-f0-9]{64}$/.test(data))
      return { mode: 'strict', ticket: data } as const;
  } catch {
    // Never include RPC arguments or provider diagnostics in errors/logs.
  }
  throw new ServiceUnavailableError('Password protection');
}

// Only a server-side Auth call may receive the original checked password.
// The mobile endpoint serialises the decision, never this return value.
export async function preparePasswordWrite(password: string, target: Target) {
  const write = await approvePasswordWrite(password, target);
  return write.mode === 'strict' ? write.ticket : password;
}
