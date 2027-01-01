// Run from the repository root with pg installed in scripts/db-tests:
// node scripts/db-tests/trial-subscriptions.mjs [path-to-postgresql-bin]
// Creates its own throwaway local cluster; no Supabase, Stripe or network credentials.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { withLocalPostgres } from './trial-local-postgres.mjs';

const migration = (name) =>
  readFile(
    new URL('../../supabase/migrations/' + name, import.meta.url),
    'utf8'
  );

async function install(admin) {
  // Extract the exact billing tables and unique indexes. Only the unrelated profile
  // fields and trigger body are stubbed. All RPCs come directly from the migrations.
  const source = await migration(
    '20260805194939_uk_earnings_statement_bookkeeping.sql'
  );
  const tables = [
    'homeowner_subscriptions',
    'contractor_subscriptions',
    'early_access_grants',
  ].map((name) => {
    const start = source.indexOf(
      'CREATE TABLE IF NOT EXISTS "public"."' + name + '" ('
    );
    const end = source.indexOf(');', start);
    assert(start >= 0 && end > start);
    return (
      source.slice(start, end + 2) +
      '\nALTER TABLE ' +
      name +
      ' ADD PRIMARY KEY(id);'
    );
  });
  const indexes = source
    .split(/\r?\n/)
    .filter((line) =>
      /^CREATE UNIQUE INDEX "idx_(homeowner_subscriptions_active_unique|contractor_subscriptions_active_contractor)"/.test(
        line
      )
    );
  assert.equal(indexes.length, 2);
  await admin.query(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,role text NOT NULL,stripe_customer_id text,
      subscription_status text DEFAULT 'none',updated_at timestamptz);
    CREATE TABLE public.help_article_views(id uuid);
    ${tables.join('\n')}
    ${indexes.join('\n')}
    ALTER TABLE early_access_grants ADD UNIQUE (user_id,grant_type);
    ALTER TABLE contractor_subscriptions ADD UNIQUE (stripe_subscription_id);
    ALTER TABLE homeowner_subscriptions ADD UNIQUE (stripe_subscription_id);
    CREATE FUNCTION public.seed_trial_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN INSERT INTO early_access_grants(user_id,role) VALUES(NEW.id,NEW.role); RETURN NEW; END $$;
    CREATE TRIGGER trg_auto_grant_early_access AFTER INSERT ON public.profiles
      FOR EACH ROW EXECUTE FUNCTION public.seed_trial_fixture();
    GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO service_role;
  `);
  await admin.query(
    await migration('20261029202626_homeowner_subscription_transitions.sql')
  );
  await admin.query(
    await migration('20261029204149_launch_privacy_and_contractor_billing.sql')
  );
  const founders = await admin.query(
    "INSERT INTO profiles(id,role) VALUES(gen_random_uuid(),'homeowner'),(gen_random_uuid(),'contractor') RETURNING id,role"
  );
  await admin.query(
    await migration('20270101145623_founder_subscription_trials.sql')
  );
  return founders.rows;
}

async function once(db, sql, params = []) {
  const { rows } = await db.query(sql, params);
  assert.equal(rows.length, 1);
  return rows[0];
}
async function reserve(db, id, role, plan, cycle = 'monthly') {
  return (
    await once(
      db,
      'SELECT public.reserve_subscription_trial($1,$2,$3,$4) AS result',
      [id, role, plan, cycle]
    )
  ).result;
}
async function link(db, params) {
  return once(
    db,
    'SELECT public.link_subscription_trial($1,$2,$3,$4,$5,$6,$7,$8)',
    params
  );
}

// Prove actual lock contention. Do not rely on Promise.all racing two queries
// that might be scheduled sequentially by the OS.
async function contend(admin, a, b, operation) {
  await a.query('BEGIN');
  const first = await operation(a);
  const second = operation(b);
  second.catch(() => {});
  try {
    let blocked = false;
    for (let i = 0; i < 100; i++) {
      const row = await once(
        admin,
        'SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked',
        [a.processID, b.processID]
      );
      if (row.blocked) {
        blocked = true;
        break;
      }
      await pause(10);
    }
    assert(blocked, 'second request should wait on the first transaction');
    await a.query('COMMIT');
    return [first, await second];
  } catch (error) {
    await a.query('ROLLBACK');
    await Promise.allSettled([second]);
    throw error;
  }
}

const cases = [
  ['homeowner', 'landlord', 'monthly', 24.99, 'agency', 49.99],
  ['homeowner', 'landlord', 'yearly', 249, 'agency', 499],
  ['homeowner', 'agency', 'monthly', 49.99, 'landlord', 24.99],
  ['homeowner', 'agency', 'yearly', 499, 'landlord', 249],
  ['contractor', 'professional', 'monthly', 29, 'enterprise', 99],
  ['contractor', 'professional', 'yearly', 290, 'enterprise', 990],
  ['contractor', 'enterprise', 'monthly', 99, 'professional', 29],
  ['contractor', 'enterprise', 'yearly', 990, 'professional', 290],
];

async function existingAccounts(admin, db) {
  for (const [role, plan, cycle, amount, upgrade] of cases) {
    const id = randomUUID();
    await admin.query('INSERT INTO profiles(id,role) VALUES($1,$2)', [
      id,
      role,
    ]);
    const table = role + '_subscriptions';
    const owner = role + '_id';
    await admin.query(
      `INSERT INTO ${table} (${owner},plan_type,plan_name,status,amount)
      VALUES ($1,$2,$2,'active',$3)`,
      [id, plan, amount]
    );
    for (const status of ['active', 'past_due', 'canceled']) {
      await admin.query(`UPDATE ${table} SET status=$2 WHERE ${owner}=$1`, [
        id,
        status,
      ]);
      assert.equal(
        (await reserve(db, id, role, upgrade, cycle)).kind,
        'standard'
      );
    }
    if (role === 'homeowner') {
      await admin.query(
        `UPDATE ${table} SET status='incomplete' WHERE ${owner}=$1`,
        [id]
      );
      assert.equal(
        (await reserve(db, id, role, plan, cycle)).kind,
        'incomplete'
      );
    }
  }
  assert.equal(
    (await once(db, 'SELECT count(*)::int AS n FROM subscription_trials')).n,
    0
  );
  console.log(
    'PASS existing paid accounts, upgrades and incomplete checkouts cannot start another trial'
  );
}

async function lifecycle(
  admin,
  a,
  b,
  [role, plan, cycle, amount, upgrade, upgradeAmount]
) {
  const id = randomUUID();
  const customer = 'cus_' + id;
  const session = 'cs_' + id;
  const price = 'price_' + plan;
  const subscription = 'sub_' + id;
  const table = role + '_subscriptions';
  const owner = role + '_id';
  const start = '2027-01-01T10:00:00Z',
    end = '2027-01-31T10:00:00Z';
  await admin.query(
    'INSERT INTO profiles(id,role,stripe_customer_id) VALUES($1,$2,$3)',
    [id, role, customer]
  );
  if (role === 'contractor')
    await admin.query(
      "INSERT INTO contractor_subscriptions(contractor_id,plan_type,plan_name,status,amount) VALUES($1,'basic','Basic','free',0)",
      [id]
    );
  const [first, second] = await contend(admin, a, b, (db) =>
    reserve(db, id, role, plan, cycle)
  );
  assert.equal(first.kind, 'trial');
  assert.equal(first.reservation.id, second.reservation.id);
  assert.equal(first.reservation.subscription_id, null);
  assert.equal(first.reservation.started_at, null);
  assert.equal(first.reservation.trial_end, null);
  assert.equal(
    (
      await once(
        a,
        `SELECT count(*)::int AS n FROM ${table} WHERE ${owner}=$1 AND status IN ('active','trial')`,
        [id]
      )
    ).n,
    0
  );
  assert.equal(
    (await reserve(a, id, role, upgrade, cycle)).reservation.id,
    first.reservation.id
  );
  const ref = first.reservation.id;
  await a.query(
    'UPDATE subscription_trials SET customer_id=$2,session_id=$3,price_id=$4 WHERE user_id=$1',
    [id, customer, session, price]
  );
  const params = [id, ref, customer, session, subscription, price, start, end];
  await assert.rejects(
    link(a, params.with(3, 'cs_other')),
    /Invalid trial checkout/
  );
  await assert.rejects(
    link(a, params.with(2, 'cus_other')),
    /Customer mismatch/
  );
  await assert.rejects(
    link(a, params.with(5, 'price_other')),
    /Invalid trial checkout/
  );
  await contend(admin, a, b, (db) => link(db, params));
  const ledger = await once(
    a,
    'SELECT * FROM subscription_trials WHERE user_id=$1',
    [id]
  );
  assert.equal(ledger.subscription_id, subscription);
  assert.equal(ledger.started_at.getTime(), Date.parse(start));
  assert.equal(ledger.trial_end.getTime(), Date.parse(end));
  await assert.rejects(
    link(a, params.with(4, 'sub_other')),
    /Ineligible trial/
  );
  const read = () =>
    once(
      a,
      `SELECT * FROM ${table} WHERE ${owner}=$1 AND stripe_subscription_id IS NOT NULL`,
      [id]
    );
  const row = await read();
  assert.equal(row.id, ref);
  assert.equal(row.status, role === 'homeowner' ? 'incomplete' : 'unpaid');
  assert.equal(row.plan_type, plan);
  assert.equal(row.billing_cycle ?? row.metadata.billingCycle, cycle);
  assert.equal(Number(row.amount), amount);
  assert.equal(row.stripe_subscription_id, subscription);
  const state = {
    status: 'trial',
    plan_type: plan,
    plan_name: plan,
    amount,
    billing_cycle: cycle,
    currency: 'gbp',
    stripe_price_id: price,
    current_period_start: start,
    current_period_end: end,
    metadata: { billingCycle: cycle },
  };
  const sync = async (extra) =>
    (
      await once(
        a,
        `SELECT public.sync_${role}_subscription($1,$2,$3,$4) AS value`,
        [id, subscription, customer, { ...state, ...extra }]
      )
    ).value;
  assert.equal((await sync({})).current, true);
  assert.equal((await read()).status, 'trial');
  assert.equal((await read()).current_period_end.getTime(), Date.parse(end));
  assert.equal((await reserve(a, id, role, upgrade, cycle)).kind, 'standard');
  assert.equal((await sync({ cancel_at_period_end: true })).current, true);
  assert.equal((await read()).cancel_at_period_end, true);
  assert.equal((await read()).status, 'trial');
  await sync({ status: 'past_due' });
  assert.equal((await read()).status, 'past_due');
  await sync({
    status: 'active',
    plan_type: upgrade,
    plan_name: upgrade,
    amount: upgradeAmount,
    stripe_price_id: 'price_' + upgrade,
  });
  assert.equal((await read()).plan_type, upgrade);
  assert.equal(Number((await read()).amount), upgradeAmount);
  await sync({ status: 'canceled' });
  assert.equal((await sync({})).current, false);
  assert.equal((await read()).status, 'canceled');
  assert.equal((await reserve(a, id, role, plan, cycle)).kind, 'standard');
  console.log(
    'PASS',
    role,
    plan,
    cycle,
    'concurrent reservations and links, billing, plan changes, cancellation and replay'
  );
}

await withLocalPostgres(async (admin, connect) => {
  const founders = await install(admin);
  const a = await connect(),
    b = await connect();
  for (const db of [a, b]) await db.query('SET ROLE service_role');
  for (const { id, role } of founders) {
    const plan = role === 'homeowner' ? 'agency' : 'enterprise';
    assert.equal((await reserve(a, id, role, plan)).kind, 'founder');
    assert.equal(
      (
        await once(
          a,
          'SELECT count(*)::int AS n FROM subscription_trials WHERE user_id=$1',
          [id]
        )
      ).n,
      0
    );
  }
  assert.equal(
    (await once(a, 'SELECT count(*)::int AS n FROM early_access_grants')).n,
    2
  );
  console.log('PASS existing grants survive, no trial reserved for founders');
  const client = await connect();
  for (const role of ['anon', 'authenticated']) {
    await client.query('SET ROLE ' + role);
    const denied = (e) => e.code === '42501';
    await assert.rejects(
      client.query('SELECT * FROM subscription_trials'),
      denied
    );
    await assert.rejects(
      reserve(client, founders[0].id, 'homeowner', 'agency'),
      denied
    );
    await assert.rejects(
      link(client, [null, null, null, null, null, null, null, null]),
      denied
    );
    await client.query('RESET ROLE');
  }
  console.log('PASS clients cannot read the ledger or invoke billing RPCs');
  await existingAccounts(admin, a);
  for (const fixture of cases) await lifecycle(admin, a, b, fixture);
  assert.equal(
    (await once(a, 'SELECT count(*)::int AS n FROM early_access_grants')).n,
    2
  );
  assert.equal(
    (await once(a, 'SELECT count(*)::int AS n FROM subscription_trials')).n,
    cases.length
  );
});
