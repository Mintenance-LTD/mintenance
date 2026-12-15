// CI starts an emulator externally and selects an installed iPhone by UDID.
// Use the embedded release bundles so the tests never depend on a Metro server.
const base = require('../../../.detoxrc.js');
const { validateReleaseEnvironment } = require('../validate-release-env.js');

if (process.env.MINTENANCE_AGENCY_DEVICE_QA !== '1') {
  throw new Error('Detox CI requires the isolated staging environment');
}
validateReleaseEnvironment();
module.exports = {
  ...base,
  apps: {
    ...base.apps,
    // The disposable simulator only runs the host architecture.
    'ios.release': {
      ...base.apps['ios.release'],
      build:
        base.apps['ios.release'].build +
        ' ARCHS=$(uname -m) ONLY_ACTIVE_ARCH=YES',
    },
    'android.release': {
      ...base.apps['android.release'],
      // Unscoped assembleAndroidTest also builds every library's own debug
      // instrumentation. Detox installs only our release app and its tests.
      build:
        'cd android && ./gradlew :app:assembleRelease :app:assembleReleaseAndroidTest -DtestBuildType=release -PreactNativeArchitectures=x86_64',
      testBinaryPath:
        'android/app/build/outputs/apk/androidTest/release/app-release-androidTest.apk',
    },
  },
  devices: {
    ...base.devices,
    ...(process.env.DETOX_IOS_UDID && {
      simulator: {
        type: 'ios.simulator',
        device: { id: process.env.DETOX_IOS_UDID },
      },
    }),
  },
};
