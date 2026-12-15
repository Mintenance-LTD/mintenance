# Password protection and rollout

## Current release boundary

Supabase Free can keep managing sign-in, email verification and recovery. Mintenance checks new passwords using the [Pwned Passwords range API](https://haveibeenpwned.com/API/v3#PwnedPasswords). The [native Supabase option](https://supabase.com/docs/guides/auth/password-security) remains off on Free. Existing passwords are not scanned at login.

This implementation depends on an application-owned trigger on managed `auth.users`. It assumes the hosted service accepts bcrypt verifiers and submits bcrypt hashes compatible with pgcrypto. Supabase can change these details. Recheck registration, recovery, sign-in and non-password flows after Auth upgrades. A provider format change should fail a new write. Never remove the guard to make a failing write succeed.

## What happens during a write

1. Web and mobile send the new password to Mintenance over HTTPS. The server validates its exact UTF-8 representation and rejects passwords over 72 bytes. Only the five-character SHA-1 prefix goes to the range service. A timeout, redirect, partial HTTP response, malformed response or positive match stops the write.
2. The server generates a fresh cost-12 bcrypt verifier and calls a service-only RPC. A private unlogged table holds the verifier against the target email for signup or the authenticated user ID for changes. No raw passwords are stored. Never enable request-body or database-parameter logging for these paths.
3. The app passes a single-use value to the usual Supabase Auth operation. The trigger verifies that value against the incoming Auth hash, installs only the approved verifier and consumes approval in the same transaction. A subsequent approval replaces an earlier one for the same target. A 60-second deadline applies even if cleanup is delayed. New requests and the five-minute recovery cron purge expired entries.
4. Ordinary password login continues to use the original password. Recovery needs recent verification. Implicit links use an OTP claim plus a corresponding recovery dispatch time. The generic OTP claim alone cannot distinguish every type of email verification.

## Cutover checklist

- Apply the reviewed migration `20261215131240_enforce_checked_password_writes.sql` to an isolated database first. Installation leaves enforcement off. Run `scripts/db-tests/checked-password-writes.sql` as a single transaction, including its rollback. Confirm direct writes, substitution, wrong targets, expiry and replay all fail.
- Only a database operator should activate enforcement. On staging, run `update password_guard.policy set enforced = true where singleton` and check `select public.password_guard_ready()`. The service role must be able to call the two broker RPCs. Public and authenticated clients must have no access.
- With the isolated staging environment injected by the deployment provider, run `npx tsx ../../scripts/db-tests/password-guard-hosted.cts --isolated-staging` from `apps/web`. This creates and removes a synthetic confirmed account, generates a recovery link without email and checks password sign-in before and after recovery.
- Validate real web and installed Android and iOS clients against the same isolated project. Check registration, confirmation links, rejected passwords, reset links, account change with MFA, old sessions, profile edits, passwordless sign-in and administrator invitations. The restricted beta relay only accepts allowlisted authenticated routes. Use an isolated client build configured for the tested API. Keep the relay restrictions intact.
- Coordinate the web deployment and the minimum supported mobile version. Legacy clients submit raw passwords directly to Auth. They cannot register or change passwords after activation. The new client refuses to proceed on a missing approval or mismatched project. Schedule a write pause during the transition and keep sign-in available.
- After client rollout and compatibility checks, install the migration in production, activate in the planned window, and run `node scripts/ci/verify-hosted-auth.cjs` with the production environment. Both GitHub and Vercel must verify the pinned project's live trigger, policy and grants. A successful readiness response alone does not test the complete user journey.

## Incident response

Pause registration and password changes if the provider, lookup or guard fails. Keep the guard enabled. Inspect redacted error counts, approval expiry, trigger status, role grants, and the recovery cron. Run the staging tests again before restoring writes. Roll back only to a build that understands the guard. Never disable enforcement with requests in flight, as Auth could otherwise persist a transport value as an account password.
