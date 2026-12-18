# Password protection and rollout

## Current release boundary

Supabase Free can keep managing sign-in, email verification and recovery. Mintenance checks new passwords using the [Pwned Passwords range API](https://haveibeenpwned.com/API/v3#PwnedPasswords). The [native Supabase option](https://supabase.com/docs/guides/auth/password-security) remains off on Free. Existing passwords are not scanned at login.

This implementation depends on an application-owned trigger on managed `auth.users`. It assumes the hosted service accepts bcrypt verifiers and submits bcrypt hashes compatible with pgcrypto. Supabase can change these details. Recheck registration, recovery, sign-in and non-password flows after Auth upgrades. A provider format change should fail a new write. Never remove the guard to make a failing write succeed.

## Compatibility release

Install `20261218184248_verify_password_compatibility.sql` after the original guard. It adds a service-only mode check and defaults compatibility to off. It leaves Auth users, sessions, hashes and the strict trigger untouched. Run `scripts/db-tests/password-write-mode.sql` in a transaction on idle isolated staging. The rollback is required.

- Keep staging strict. For the legacy production window an operator can opt in with `update password_guard.policy set compatibility = true where singleton and not enforced and not exists(select from password_guard.pending)`. Check that `select public.password_write_mode(), public.password_guard_ready()` returns `compatibility, false`. Never turn off an already strict project to get this result.
- All updated clients must get a successful server check. Only explicit compatibility uses the original checked password at Supabase. The mobile broker returns a mode and matching project URL and never echoes the password. A missing decision, pending strict ticket, provider outage or broken trigger blocks the updated write. Existing logins never call this check.
- Older apps and direct Supabase clients can still submit a password without the server check. Compatibility protects the updated application flows only. A deployment does not update installed apps. Roll out the new mobile build and verify adoption and recovery before the strict cutover.
- The release preflight requires matching mode and readiness responses from the production project plus a public known-breached range probe. A missing or ambiguous policy fails closed. Check the actual client journeys separately.

### Mobile beta gateway

The production gateway in `supabase/functions/mobile-api-relay` keeps the legacy password-only probe local. A signup email selects the fixed production broker. Only verified beta users can submit a reset with a matching bearer and recent recovery credentials. The production entrypoint restricts extra Auth routes during this release. Do not copy the staging origin or project ID. Deploy only the handler and index after the web release is ready. Test both gateways with `node --experimental-strip-types --test supabase/functions/mobile-api-relay/handler.test.ts supabase/functions/mobile-api-relay/password-check.test.ts scripts/staging/mobile-api-relay/handler.test.ts`.

## Strict writes

1. Web and mobile send the new password to Mintenance over HTTPS. The server validates its exact UTF-8 representation and rejects passwords over 72 bytes. Only the five-character SHA-1 prefix goes to the range service. A timeout, redirect, partial HTTP response, malformed response or positive match stops the write.
2. The server generates a fresh cost-12 bcrypt verifier and calls a service-only RPC. A private unlogged table holds the verifier against the target email for signup or the authenticated user ID for changes. No raw passwords are stored. Never enable request-body or database-parameter logging for these paths.
3. The app passes a single-use value to the usual Supabase Auth operation. The trigger verifies that value against the incoming Auth hash, installs only the approved verifier and consumes approval in the same transaction. A subsequent approval replaces an earlier one for the same target. A 60-second deadline applies even if cleanup is delayed. New requests and the five-minute recovery cron purge expired entries.
4. Ordinary password login continues to use the original password. Recovery needs recent verification. Implicit links use an OTP claim plus a corresponding recovery dispatch time. The generic OTP claim alone cannot distinguish every type of email verification.

## Admin account setup

The staff creation route still requires an administrator with recent MFA and an approved email domain. Native invite acceptance failed on the guarded staging database when Auth attempted a password write. Do not exempt invite or administrator writes from the trigger.

The route creates an unconfirmed account with a checked random password, immediately discards the password and verifies the profile role before requesting a standard recovery email. A failure to confirm the role or request delivery triggers cleanup of that new account. Check the audit trail if cleanup fails. The email contains a password setup link. No initial password is sent. Use the exact allowed recovery URL without query parameters. After successful recovery the saved profile role selects the sign-in page. Staff sign-in still requires MFA.

For a controlled delivery test, verify the HTTPS app origin and the allowed `/reset-password` redirect, then use an authorised staging inbox. Verify receipt, breach rejection, password setup, redirection to `/admin/login`, staff MFA and sign-out. Check delivery separately from the API acknowledgement. Review any outstanding native invites before enabling enforcement.

## Staging checks

The staging gateway source lives in `scripts/staging/mobile-api-relay`. Deploy only its `index.ts` and `handler.ts` as `mobile-api-relay` on the isolated staging project. The production beta function in `supabase/functions` has a different routing policy. Keep the configured QA IDs, revocation checks and server-only Vercel credential in place. Check that the protected native QA alias points to the reviewed staging preview before testing. The password endpoint verifies the Auth project in each approval.

- Run `node --experimental-strip-types --test scripts/staging/mobile-api-relay/handler.test.ts` on Node 22.23.5. The public check accepts just the password and optional sign-up email. Resets require a verified, approved user and matching bearer. The API checks recent recovery proof.
- Run `node scripts/db-tests/password-preview.cjs --isolated-staging` from the repository root in a trusted staging process. Inject the staging URL, public client key and server credential used by the hosted probe plus the development Vercel OIDC token for the native QA project. Use Edge on Windows or Playwright Chromium elsewhere. The test uses a confirmed temporary account and an unsent recovery link. It requires two reset attempts in one window. Keep the rate limit intact, wait for a new window after a 429 and verify fixture cleanup before retrying. Never enable browser traces, video or network logging for this flow.
- The installed-app smoke workflow checks pinned staging packages, a known breached registration at the last step and both role dashboards. It uses separate photo accounts to check job access and the contractor photo screen. See apps/mobile/e2e/README.md. A smoke pass alone cannot satisfy the native release gate. Run **Mobile App Testing** on the exact client commit and verify both signed-in Detox jobs. A physical device or mail sandbox is still needed for inbox delivery and link handling.

## Cutover checklist

- Apply the reviewed migration `20261215131240_enforce_checked_password_writes.sql` to an isolated database first. Installation leaves enforcement off. Run `scripts/db-tests/checked-password-writes.sql` as a single transaction, including its rollback. Confirm direct writes, substitution, wrong targets, expiry and replay all fail.
- Only a database operator should activate enforcement. On staging, run `update password_guard.policy set enforced = true, compatibility = false where singleton` and check `select public.password_guard_ready()`. The service role must be able to call the two broker RPCs. Public and authenticated clients must have no access.
- With the isolated staging environment injected by the deployment provider, run `npx tsx ../../scripts/db-tests/password-guard-hosted.cts --isolated-staging` from `apps/web`. This creates and removes a synthetic confirmed account, generates a recovery link without email and checks password sign-in before and after recovery.
- Validate real web and installed Android and iOS clients against the same isolated project. Check registration, confirmation links, rejected passwords, reset links, account change with MFA, old sessions, profile edits, passwordless sign-in and administrator invitations. Use the isolated QA client and preserve the production beta allowlist.
- Coordinate the web deployment and the minimum supported mobile version. Legacy clients submit raw passwords directly to Auth. They cannot register or change passwords after activation. The new client refuses to proceed on a missing approval or mismatched project. Schedule a write pause during the transition and keep sign-in available.
- Install the guard migration in its dormant state. After client rollout and compatibility checks, switch both flags in the same statement as on staging during the planned window and run `node scripts/ci/verify-hosted-auth.cjs` with the production environment. Both GitHub and Vercel must verify the pinned project's live trigger, policy and grants. A successful readiness response alone does not test the complete user journey.

## Incident response

Pause registration and password changes if the provider, lookup or guard fails. Keep the guard enabled. Inspect redacted error counts, approval expiry, trigger status, role grants, and the recovery cron. Run the staging tests again before restoring writes. Roll back only to a build that understands the guard. Never disable enforcement with requests in flight, as Auth could otherwise persist a transport value as an account password.
