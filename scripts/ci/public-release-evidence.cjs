'use strict';
// Only identifiers for reviewed records belong here. Never log evidence bodies,
// operator names, user data, credentials or links to private incident tickets.
const required = [
  'restoreDatabase',
  'restorePrivateObjects',
  'reconcilePayment',
  'bankSettlement',
  'rollback',
  'alertReceived',
  'scheduledJobFreshness',
  'supportCoverage',
  'cancellationAndRefund',
  'passwordRecovery',
  'clientAdoption',
  'strictAuthRollback',
  'directoryAccess',
  'storageAccess',
  'iosAcceptance',
  'androidAcceptance',
  'webJourneys',
  'accessibility',
  'paymentPerimeter',
  'sellerReporting',
  'privacyReview',
  'moderation',
  'legalTerms',
  'companyDetails',
];
const duties = [
  'recovery',
  'incident',
  'urgentRepair',
  'dispute',
  'refund',
  'privacy',
  'notifications',
];
function verifyPublicRelease({ mode, sha, evidence, now = Date.now() }) {
  const issues = [];
  if (mode !== 'strict') issues.push('strict password enforcement');
  if (!/^[a-f0-9]{40}$/.test(sha || '') || evidence?.commit !== sha)
    issues.push('matching commit');
  const validId = (s) =>
    typeof s === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9_.:/-]{2,150}$/.test(s) &&
    !/^(?:unknown|none|todo|pending|example|tbd|n\/a)$/i.test(s);
  for (const key of required) {
    const check = evidence?.checks?.[key];
    const age = now - Date.parse(check?.at);
    if (
      check?.result !== 'passed' ||
      !validId(check.record) ||
      !validId(check.reviewer) ||
      !Number.isFinite(age) ||
      age < 0 ||
      age > 30 * 86400000
    )
      issues.push(key);
  }
  for (const duty of duties) {
    const pair = evidence?.owners?.[duty];
    if (
      !validId(pair?.primary) ||
      !validId(pair?.backup) ||
      pair.primary === pair.backup
    )
      issues.push(duty + ' cover');
  }
  for (const metric of ['rpoMinutes', 'rtoMinutes']) {
    const timing = evidence?.[metric];
    if (
      !Number.isFinite(timing?.target) ||
      !Number.isFinite(timing?.observed) ||
      timing.target < 0 ||
      timing.observed < 0 ||
      timing.observed > timing.target
    )
      issues.push(metric);
  }
  for (const platform of ['android', 'ios']) {
    if (!validId(evidence?.minimumClient?.[platform]))
      issues.push(platform + ' version floor');
  }
  if (issues.length)
    throw Error('Public release blocked. Check ' + issues.join(', '));
}
function checkStage(mode, env) {
  const stage = env.MINTENANCE_RELEASE_STAGE || 'beta';
  if (stage === 'beta') return;
  if (stage !== 'public') throw Error('Unknown release stage');
  let evidence;
  try {
    evidence = JSON.parse(env.PUBLIC_RELEASE_EVIDENCE || '{}');
  } catch {
    throw Error('Unreadable public release evidence');
  }
  verifyPublicRelease({
    mode,
    sha: env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA,
    evidence,
  });
}
module.exports = { required, duties, verifyPublicRelease, checkStage };
