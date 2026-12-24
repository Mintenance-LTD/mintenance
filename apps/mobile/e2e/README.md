# Mobile acceptance on staging

Use dedicated, synthetic homeowner and contractor identities in the staging Auth project. Confirm both accounts, set the matching profile roles, finish first-run onboarding and add their IDs to the staging relay's allowed users. Use disposable test data and test-mode payments. Never reuse a real customer's credentials or a staff account.

Use a marketplace-verified synthetic contractor for the map case. The unverified state has its own screen test and must continue to block discovery. Never grant a staff role or change verification in the test runner.

Assign one job titled `[QA] Staging kitchen tap repair` to this pair with status `assigned`. Both roles must see that same job on the Jobs tab. Keep it separate from any disposable jobs used to test bidding. The payment tests use this pair with no saved cards, transactions or escrow balances. The photo suite uses another pair and an assigned job titled `[QA] Photo workflow`. Its staging records simulate an accepted contract past the cancellation window, escrow held without auto-release, no before photos and no active restriction. This checks the UI only. Test signatures, payment processing, real camera capture and later lifecycle transitions separately. Keep the photo IDs in the staging relay’s `STAGING_MOBILE_PHOTO_USER_IDS` list.

Fresh installs can show onboarding even when the user has completed web onboarding. The tests use visible defer actions and then require both the dashboard and the correct role action. A successful Auth response alone cannot satisfy the device gate.

On a GitHub-hosted macOS staging runner, the Xcode `simctl keychain` reset targets the exact simulator selected in this job. Local and self-hosted runs must use a clean simulator. On iOS, animations start on the welcome screen. Use bounded waits for visible login controls and dashboard actions. Fresh processes restore the default synchronization behavior.

Only the disposable GitHub-hosted Android staging emulator changes airplane mode. The network suite must see the Offline banner and then restore connectivity. On that emulator it uses bounded UI waits from launch through reconnection because registering the Detox AsyncStorage idling resource during cache writes has blocked the main thread. Each new process restores automatic synchronization. The iOS simulator shares its host's network and exercises the same navigation and resume paths online. Verify real iPhone disconnection, queued writes and reconnection separately. No test in this suite submits an offline job. A URL synchronisation exclusion in Detox cannot simulate a lost connection.

The full Mobile App Testing workflow runs the authentication file first on each platform. If that file fails, the job stays red and the remaining suites are untested. After it passes, a second Detox invocation runs every other test file. Only a pass from both invocations counts. Failure diagnostics check a fixed list of screen markers in memory. Never attach signed-in screenshots, native hierarchies or raw device logs to a public workflow.

Supply the following values to the Detox test process through the CI secret store or a local secret manager.

| Role | Email | Password |
| --- | --- | --- |
| Homeowner | `MOBILE_E2E_HOMEOWNER_EMAIL` | `MOBILE_E2E_HOMEOWNER_PASSWORD` |
| Contractor | `MOBILE_E2E_CONTRACTOR_EMAIL` | `MOBILE_E2E_CONTRACTOR_PASSWORD` |
| Photo homeowner | `MOBILE_E2E_PHOTO_HOMEOWNER_EMAIL` | `MOBILE_E2E_PHOTO_HOMEOWNER_PASSWORD` |
| Photo contractor | `MOBILE_E2E_PHOTO_CONTRACTOR_EMAIL` | `MOBILE_E2E_PHOTO_CONTRACTOR_PASSWORD` |

Keep these values out of Expo public variables, the source tree and build artifacts. The workflows inject them only when running Detox. Each helper rejects missing fixture values before typing any credentials. A successful build by itself does not certify sign-in.

Android builds compile `expo-task-manager` and its required Gradle project `unimodules-app-loader` from the locked source. The 14.0.9 task manager archive places `BuildConfig.class` under `taskManager` but declares `taskmanager`. R8 rejects that mismatch when building the instrumentation APK on Linux. Review both Android autolinking overrides at the next Expo upgrade and remove them once the prebuilt archive passes release instrumentation with minification enabled.

The staging builds require the four public settings checked by the workflow. The native jobs use their embedded bundles with OTA updates disabled. The Android test runner targets the attached CI emulator and the iOS runner uses the installed simulator selected by UDID. Run **Mobile App Testing** on the intended release revision and require both device jobs to pass. Separately verify signing, installation, upgrades and physical-device integrations.
