#!/usr/bin/env bash
# Runs only after Gradle exits. Keep signing keys out of the checkout and Gradle.
set +x
set -euo pipefail
umask 077
node scripts/ci/android-beta.cjs preflight

tools="$ANDROID_HOME/build-tools/35.0.0"
unsigned=apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk
test -s "$unsigned"
work=$(mktemp -d "$RUNNER_TEMP/standalone-beta.XXXXXXXX")
trap 'rm -f -- "$work"/{aligned.apk,beta.p12,signing-password.txt,mintenance-beta.apk,metadata.json,entries,badging,sealed.age}; rmdir "$work"' EXIT

"$tools/zipalign" -P 16 -f 4 "$unsigned" "$work/aligned.apk"
cd "$work"
node -e "require('node:fs').writeFileSync('signing-password.txt',require('node:crypto').randomBytes(32).toString('hex')+'\n',{mode:0o600,flag:'wx'})"
keytool -genkeypair -noprompt -storetype PKCS12 -keystore beta.p12 \
  -storepass:file signing-password.txt -alias mintenance-beta \
  -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Mintenance Android Staging Beta'
"$tools/apksigner" sign --ks beta.p12 --ks-type PKCS12 --ks-key-alias mintenance-beta \
  --ks-pass file:signing-password.txt --v4-signing-enabled false \
  --out mintenance-beta.apk aligned.apk
"$tools/zipalign" -c -P 16 4 mintenance-beta.apk

# Verify the release artifact against the fresh signing identity, not just
# the signing tool's exit status. Reject debug, test or unbundled output.
cert=$(keytool -exportcert -keystore beta.p12 -storepass:file signing-password.txt \
  -alias mintenance-beta | sha256sum | cut -d' ' -f1)
report=$("$tools/apksigner" verify --print-certs mintenance-beta.apk)
grep -Fxiq "Signer #1 certificate SHA-256 digest: $cert" <<< "$report"
if grep -q '^Signer #2 ' <<< "$report"; then exit 1; fi
"$tools/aapt" dump badging mintenance-beta.apk > badging
grep -Fq "package: name='com.mintenance.app.staging.beta' versionCode='61'" badging
if grep -Eq '^application-debuggable|^instrumentation:' badging; then exit 1; fi
unzip -Z1 mintenance-beta.apk > entries
grep -Fxq 'assets/index.android.bundle' entries
grep -q '^lib/arm64-v8a/' entries
grep -q '^lib/armeabi-v7a/' entries
digest=$(sha256sum mintenance-beta.apk | cut -d' ' -f1)
printf '{"package":"com.mintenance.app.staging.beta","versionCode":61,"commit":"%s","apkSha256":"%s","signerSha256":"%s","keyAlias":"mintenance-beta"}\n' \
  "$GITHUB_SHA" "$digest" "$cert" > metadata.json

# Stream the exact four files through age. Only the encrypted file goes to
# the upload step, and only after both tar and age have succeeded.
tar -czf - mintenance-beta.apk beta.p12 signing-password.txt metadata.json \
  | age --encrypt --recipient "$BETA_RECIPIENT_AGE" --output sealed.age
test -s sealed.age
mv -- sealed.age "$RUNNER_TEMP/private-android-beta.tar.gz.age"
