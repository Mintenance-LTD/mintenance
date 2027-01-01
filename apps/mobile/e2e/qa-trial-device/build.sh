#!/usr/bin/env bash
# A separate offline application. Never change the Mintenance project or sign a release.
set -euo pipefail

if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted ||
      "${RUNNER_OS:-}" != Linux || "${GITHUB_EVENT_NAME:-}" != workflow_dispatch ||
      "${GITHUB_REPOSITORY:-}" != Mintenance-LTD/mintenance ||
      "${GITHUB_REF:-}" != refs/heads/qa/trial-20270101 ||
      "${MINTENANCE_TRIAL_DEVICE_QA:-}" != 1 || "$PWD" != "${GITHUB_WORKSPACE:-}" ]]; then
  echo 'Only the opt-in Android trial job may build this fixture.' >&2
  exit 1
fi

export EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1 NODE_ENV=production
export SENTRY_DISABLE_AUTO_UPLOAD=true
test ! -e trial-device-qa
node apps/mobile/e2e/qa-trial-device/prepare.cjs
cd trial-device-qa
node ../node_modules/expo/bin/cli prebuild --no-install --platform android \
  --template ../node_modules/expo/template.tgz
cd android
./gradlew :app:assembleRelease --no-daemon --no-parallel --max-workers=2 \
  '-Dorg.gradle.jvmargs=-Xmx3072m -XX:MaxMetaspaceSize=1536m' \
  -PreactNativeArchitectures=x86_64

apk=app/build/outputs/apk/release/app-release.apk
aapt="$ANDROID_HOME/build-tools/35.0.0/aapt"
permissions=$("$aapt" dump permissions "$apk")
if grep -q 'android.permission.INTERNET' <<< "$permissions"; then
  echo 'The offline fixture unexpectedly requests internet access.' >&2
  exit 1
fi
echo 'The disposable Android trial fixture was built without internet permission.'
