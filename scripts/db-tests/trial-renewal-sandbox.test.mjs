// Offline only. No Stripe SDK, account, clock or database is required.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkRenewals } from './trial-renewal-sandbox.mjs';

const script = fileURLToPath(
  new URL('./trial-renewal-sandbox.mjs', import.meta.url)
);
const flag = '--confirm-disposable-sandbox';
const fake = ['rk', 'test', 'offlinefixture'].join('_');
for (const [reason, key, args, mode] of [
  ['missing key', '', [flag]],
  ['live key', ['sk', 'live', 'offlinefixture'].join('_'), [flag]],
  ['missing confirmation', fake, []],
  ['production', fake, [flag], 'production'],
]) {
  test('refuses ' + reason + ' before loading Stripe', () => {
    // Restrict file access to the script itself, preventing SDK loading even
    // if a guard regresses. The child inherits no credentials.
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-permission',
        '--allow-fs-read=' + script,
        script,
        ...args,
      ],
      {
        encoding: 'utf8',
        env: { NODE_ENV: mode ?? 'test', MINTENANCE_TRIAL_SANDBOX_KEY: key },
      }
    );
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /Refusing to run/);
  });
}

function fixture(
  delayed = [],
  afterDelay = {},
  plan = 'professional',
  pence = 2900
) {
  const trialEnd = 1_800_000_000;
  const trials = ['paid', 'declined', 'cancelled'].map((scenario) => ({
    scenario,
    subscription: scenario,
    initialInvoice: 'initial',
  }));
  const checkpoints = [],
    events = [],
    errors = [],
    reads = [];
  const verify = () =>
    checkRenewals({
      trialEnd,
      trials,
      plan,
      advanceTo: (target) => checkpoints.push((target - trialEnd) / 3600),
      output: {
        log: (...args) => events.push(args.join(' ')),
        error: (...args) => errors.push(args),
      },
      read: (scenario) => {
        const late = checkpoints.at(-1) === 74;
        reads.push(scenario);
        const draft = delayed.includes(scenario) && !late;
        const cancelled = scenario === 'cancelled';
        const declined = scenario === 'declined' && !draft;
        return {
          livemode: false,
          status: cancelled ? 'canceled' : declined ? 'past_due' : 'active',
          latest_invoice: {
            id: cancelled ? 'initial' : 'cycle',
            currency: 'gbp',
            amount_due: cancelled ? 0 : pence,
            amount_paid: !draft && scenario === 'paid' ? pence : 0,
            status: draft ? 'draft' : declined ? 'open' : 'paid',
            attempt_count: draft || cancelled ? 0 : 1,
            automatically_finalizes_at: draft ? trialEnd + 72 * 3600 : null,
            webhooks_delivered_at: null,
            ...(late && afterDelay[scenario]),
          },
        };
      },
    });
  return { verify, checkpoints, events, errors, reads };
}

test('reports on-time renewal, decline and cancellation without extra advancement', async () => {
  const run = fixture();
  await run.verify();
  assert.deepEqual(run.checkpoints, [2]);
  assert.equal(
    run.events.filter((event) => event.startsWith('PASS timing')).length,
    2
  );
  assert.equal(
    run.events.filter((event) => event.startsWith('PASS outcome')).length,
    3
  );
  assert.deepEqual(run.errors, []);
});

test('requires exactly £49.99 at renewal for the monthly Agency control', async () => {
  const trial = fixture([], {}, 'agency', 4999);
  await trial.verify();
  assert.ok(
    trial.events.includes(
      'PASS outcome paid at +2h active 4999 pence due 4999 pence paid'
    )
  );
  assert.ok(
    trial.events.includes(
      'PASS outcome declined at +2h past_due 4999 pence due 0 pence paid'
    )
  );
  await assert.rejects(
    fixture([], {}, 'agency', 2900).verify,
    /failed its billing checks/
  );
});

test('keeps timing failed even when the 72h drafts later collect or decline', async () => {
  const run = fixture(['paid', 'declined']);
  await assert.rejects(run.verify, /no automatic payment attempt/);
  assert.deepEqual(run.checkpoints, [2, 74]);
  assert.equal(run.errors.length, 2);
  for (const [label, , data] of run.errors) {
    assert.equal(label, 'FAIL timing');
    assert.equal(data.scheduledFinalizationHoursAfterTrial, 72);
    assert.equal(data.webhooksDeliveredAt, null);
  }
  assert.deepEqual(run.events, [
    'PASS outcome cancelled at +2h canceled 0 pence due 0 pence paid',
    'PASS outcome paid at +74h active 2900 pence due 2900 pence paid',
    'PASS outcome declined at +74h past_due 2900 pence due 0 pence paid',
  ]);
});

test('limits follow-up to the pending invoice and fails if it still has no attempt', async () => {
  const run = fixture(['paid'], { paid: { attempt_count: 0, amount_paid: 0 } });
  await assert.rejects(run.verify, /paid at \+74h failed its billing checks/);
  assert.deepEqual(run.checkpoints, [2, 74]);
  assert.deepEqual(run.reads, ['paid', 'declined', 'cancelled', 'paid']);
  assert.equal(run.errors[1][0], 'FAIL outcome');
});

test('does not count the original free invoice as an on-time cycle attempt', async () => {
  const messages = [];
  await assert.rejects(
    checkRenewals({
      trials: [
        { scenario: 'paid', subscription: 'paid', initialInvoice: 'initial' },
      ],
      trialEnd: 1_800_000_000,
      advanceTo: () => {},
      read: () => ({
        livemode: false,
        status: 'active',
        latest_invoice: { id: 'initial', attempt_count: 1 },
      }),
      output: { log: () => {}, error: (...args) => messages.push(args) },
    }),
    /no automatic payment attempt.*failed its billing checks/
  );
  assert.equal(messages[0][2].invoice, 'not created');
});

test('does not count another invoice or an incorrect amount as eventual success', async () => {
  const run = fixture(['paid', 'declined'], {
    paid: { id: 'different' },
    declined: { amount_paid: 2900 },
  });
  await assert.rejects(
    run.verify,
    /paid at \+74h failed.*declined at \+74h failed/
  );
  assert.equal(
    run.errors.filter(([label]) => label === 'FAIL outcome').length,
    2
  );
});
