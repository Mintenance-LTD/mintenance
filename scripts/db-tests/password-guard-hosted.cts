// Isolated, opt-in QA probe. No emails or existing account mutations.
// Run from apps/web with tsx, in a trusted staging environment.
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { preparePasswordWrite } from '../../apps/web/lib/checked-password';
import { hasRecentRecovery } from '../../apps/web/lib/recovery-session';

const stage = 'https://pzothyoipifjwnypzcuv.supabase.co';
let phase = 'target';
function requireCheck(value: unknown, label: string): asserts value {
  if (!value) throw new Error(label);
  console.log('Password QA passed - ' + label);
}
async function run() {
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  requireCheck(
    process.argv[2] === '--isolated-staging' &&
      process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') === stage &&
      process.env.VERCEL_ENV !== 'production' &&
      service &&
      anon,
    'staging target'
  );
  const options = {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  };
  const admin = createClient(stage, service, options);
  const client = createClient(stage, anon, options);
  const email = 'guard-' + randomUUID() + '@example.invalid';
  const fresh = () =>
    'Mh7!' +
    randomBytes(32)
      .toString('hex')
      .replace(/[0-9a]/g, (digit) =>
        String.fromCharCode(75 + parseInt(digit, 16))
      );
  const initial = fresh(),
    next = fresh();
  phase = 'guard';
  const { data: active, error } = await admin.rpc('password_guard_ready');
  requireCheck(!error && active === true, 'database guard');
  let id: string | undefined;
  try {
    phase = 'registration';
    const ticket = await preparePasswordWrite(initial, { email });
    const approval = await admin.rpc('issue_registration_admission', {
      p_email: email,
      p_purpose: 'fixture',
    });
    requireCheck(
      !approval.error && approval.data,
      'synthetic account reservation'
    );
    const created = await admin.auth.admin.createUser({
      id: approval.data,
      email,
      password: ticket,
      email_confirm: true,
      user_metadata: {
        role: 'homeowner',
        first_name: 'Staging',
        last_name: 'Fixture',
      },
    });
    if (
      created.data.user?.email === email &&
      created.data.user.id === approval.data
    )
      id = created.data.user.id;
    requireCheck(!created.error && id, 'confirmed synthetic account');
    phase = 'login';
    const login = await client.auth.signInWithPassword({
      email,
      password: initial,
    });
    requireCheck(
      login.data.user?.id === id &&
        !hasRecentRecovery(login.data.session, login.data.user),
      'password session excluded from recovery'
    );
    await client.auth.signOut();
    phase = 'recovery link';
    const generated = await admin.auth.admin.generateLink({
      type: 'recovery',
      email,
    });
    requireCheck(
      generated.data.user?.id === id && generated.data.properties?.hashed_token,
      'unsent recovery link'
    );
    phase = 'recovery verification';
    const recovered = await client.auth.verifyOtp({
      type: 'recovery',
      token_hash: generated.data.properties.hashed_token,
    });
    requireCheck(
      recovered.data.session && recovered.data.user?.id === id,
      'recovery identity'
    );
    const session = await client.auth.setSession(recovered.data.session);
    requireCheck(
      session.data.user?.id === id &&
        hasRecentRecovery(session.data.session, session.data.user),
      'recovery proof'
    );
    phase = 'password change';
    const changed = await client.auth.updateUser({
      password: await preparePasswordWrite(next, { userId: id }),
    });
    requireCheck(
      changed.data.user?.id === id && !changed.error,
      'guarded recovery'
    );
    await client.auth.signOut();
    const signedIn = await client.auth.signInWithPassword({
      email,
      password: next,
    });
    requireCheck(signedIn.data.user?.id === id, 'new password sign-in');
    await client.auth.signOut();
  } finally {
    if (id) {
      const removed = await admin.auth.admin.deleteUser(id);
      if (removed.error) phase = 'fixture removal';
      requireCheck(!removed.error, 'fixture removal');
    }
  }
}
run()
  .then(() => process.exit(0))
  .catch(() => {
    console.error('Password QA failed during ' + phase);
    process.exit(1);
  });
