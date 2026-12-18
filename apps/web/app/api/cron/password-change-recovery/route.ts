import { withCronHandler } from '@/lib/cron-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { ServiceUnavailableError } from '@/lib/errors/api-error';
export const maxDuration = 60;
export const GET = withCronHandler('password-change-recovery', async () => {
  const { data, error } = await serverSupabase.rpc(
    'recover_password_change_revocations'
  );
  if (error) throw new ServiceUnavailableError('Password session cleanup');
  const { error: expiryError } = await serverSupabase.rpc(
    'expire_password_approvals'
  );
  if (expiryError)
    throw new ServiceUnavailableError('Password approval cleanup');
  return { processed: data };
});
