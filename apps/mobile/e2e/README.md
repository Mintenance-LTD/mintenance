# Mobile acceptance on staging

Use dedicated, synthetic homeowner and contractor identities in the staging Auth project. Confirm both accounts, set the matching profile roles, finish first-run onboarding and add their IDs to the staging relay's allowed users. Use disposable test data and test-mode payments. Never reuse a real customer's credentials or a staff account.

Assign one job titled `[QA] Staging kitchen tap repair` to this pair with status `assigned`. Both roles must see that same job on the Jobs tab. Keep it separate from any disposable jobs used to test bidding.

Supply the following values to the Detox test process through the CI secret store or a local secret manager.

| Role | Email | Password |
| --- | --- | --- |
| Homeowner | `MOBILE_E2E_HOMEOWNER_EMAIL` | `MOBILE_E2E_HOMEOWNER_PASSWORD` |
| Contractor | `MOBILE_E2E_CONTRACTOR_EMAIL` | `MOBILE_E2E_CONTRACTOR_PASSWORD` |

Keep these values out of Expo public variables, the source tree and build artifacts. The workflows inject them only when running Detox. Each helper rejects missing fixture values before typing any credentials. A successful build by itself does not certify sign-in.

Android builds compile `expo-task-manager` and its required Gradle project `unimodules-app-loader` from the locked source. The 14.0.9 task manager archive places `BuildConfig.class` under `taskManager` but declares `taskmanager`. R8 rejects that mismatch when building the instrumentation APK on Linux. Review both Android autolinking overrides at the next Expo upgrade and remove them once the prebuilt archive passes release instrumentation with minification enabled.

The staging builds require the four public settings checked by the workflow. The native jobs use their embedded bundles with OTA updates disabled. The Android test runner targets the attached CI emulator and the iOS runner uses the installed simulator selected by UDID. Run **Mobile App Testing** on the intended release revision and require both device jobs to pass. Separately verify signing, installation, upgrades and physical-device integrations.
