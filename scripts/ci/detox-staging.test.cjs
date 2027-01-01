const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { AndroidConfig } = require('@expo/config-plugins');
const yaml = require('js-yaml');
const { prepareAndroid } = require('../../apps/mobile/e2e/prepare-android.cjs');
const { runAcceptance } = require('../../apps/mobile/e2e/with-fixtures.cjs');
const { withPhotoFixture } = require('../../apps/mobile/e2e/with-photo-fixture.cjs');

test('keyboard diagnostics report progress without printing input or view trees', () => {
  const { classify } = require('./keyboard-log.cjs');
  for (const mark of ['first rules met 1', 'letters rules met 3', 'number rules met 4', 'software keyboard met all five rules']) {
    assert.equal(classify('Mint QA ' + mark), 'Mint QA ' + mark);
  }
  assert.equal(classify('Mint QA registration visible private-data'), null);
  assert.equal(classify('SecureTextField: private-data'), null);
  assert.equal(classify('/private/RegistrationKeyboard.swift:33: error: private-data'), 'Keyboard probe failed at Swift line 33');
  assert.equal(classify('Failed to launch /private/path'), 'Keyboard probe runner startup failed');
  assert.equal(classify('Test runner timed out with private-data'), 'Keyboard probe timeout');
  assert.equal(classify('Simulator unavailable during setup'), 'Keyboard probe simulator warning');
  const workflow = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows/mobile-tests.yml'), 'utf8');
  assert.match(workflow, /set -eo pipefail[^]*xcodebuild test[^]*\| node "\$GITHUB_WORKSPACE\/scripts\/ci\/keyboard-log.cjs"/);
  assert.match(workflow, /simctl bootstatus[^]*simctl install[^]*simctl launch[^]*simctl terminate[^]*simctl uninstall[^]*simctl install[^]*xcodebuild test/);
});

test('the standalone photo UI is injected only for hosted Detox and restored even on build failure', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'detox-photo-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'index.ts');
  const source = fs.readFileSync(path.join(__dirname, '../../apps/mobile/index.ts'), 'utf8');
  assert.doesNotMatch(source, /PhotoFixture|detox-photo-fixture/);
  fs.writeFileSync(file, source);
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_WORKFLOW: 'Mobile App Testing',
    RUNNER_ENVIRONMENT: 'github-hosted',
    RUNNER_OS: 'Linux',
    EXPO_PUBLIC_ENVIRONMENT: 'staging',
    MINTENANCE_AGENCY_DEVICE_QA: '1',
  };
  const args = ['npx', 'detox', 'build', '-C', './e2e/detox.ci.cjs', '-c', 'android.att.release'];
  const build = t.mock.fn(() => {
    assert.match(fs.readFileSync(file, 'utf8'), /registerRootComponent\(withPhotoFixture\(App\)\)/);
    throw new Error('simulated build failure');
  });
  for (const key of [...Object.keys(env), 'EAS_BUILD']) {
    assert.throws(() => withPhotoFixture({ ...env, [key]: 'other' }, args, file, build), /isolated/);
  }
  assert.throws(() => withPhotoFixture(env, ['eas', 'build'], file, build), /isolated/);
  assert.equal(build.mock.callCount(), 0);
  assert.throws(() => withPhotoFixture(env, args, file, build), /simulated/);
  assert.equal(fs.readFileSync(file, 'utf8'), source);
  const ios = [...args.slice(0, -1), 'ios.sim.release'];
  assert.throws(() => withPhotoFixture({ ...env, RUNNER_OS: 'macOS' }, ios, file, build), /simulated/);
  assert.equal(fs.readFileSync(file, 'utf8'), source);
  assert.equal(build.mock.callCount(), 2);
});

test('Node can load every Detox suite with the real Jest transform before building devices', () => {
  // Collect test definitions only. Never run the device actions outside Detox.
  const mobile = path.resolve(__dirname, '../../apps/mobile');
  const e2e = path.join(mobile, 'e2e');
  const {
    roots,
    testMatch,
    transform,
    transformIgnorePatterns,
  } = require('../../apps/mobile/e2e/jest.config.js');
  const config = {
    rootDir: mobile,
    roots,
    testMatch,
    transform,
    transformIgnorePatterns,
    testEnvironment: 'node',
  };
  const output = require('node:child_process').execFileSync(
    process.execPath,
    [
      require.resolve('jest/bin/jest'),
      '--config',
      JSON.stringify(config),
      '--runInBand',
      '--no-cache',
      '--testNamePattern=(?!)',
      '--json',
      '--silent',
    ],
    {
      cwd: mobile,
      timeout: 60000,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        EXPO_PUBLIC_ENVIRONMENT: 'staging',
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  const result = JSON.parse(output);
  const expected = fs
    .readdirSync(e2e)
    .filter((file) => /\.test\.(ts|js)$/.test(file));
  assert.ok(expected.length > 0);
  assert.equal(result.numFailedTestSuites, 0);
  assert.equal(result.numTotalTestSuites, expected.length);
  assert.ok(result.numTotalTests > 0);
});

test('focus diagnostics only report the foreground package', () => {
  const { require: loadTs } = require('tsx/cjs/api');
  const { focusedPackage } = loadTs(
    '../../apps/mobile/e2e/fresh-install.ts',
    __filename
  );
  assert.equal(
    focusedPackage(
      'mCurrentFocus=Window{ab12 u0 com.example.test/.MainActivity private}'
    ),
    'com.example.test'
  );
  assert.equal(
    focusedPackage('mCurrentFocus=null\n  private.app/.Main'),
    'unknown'
  );
});

test('keychain isolation is restricted to the selected hosted QA simulator', () => {
  const { require: loadTs } = require('tsx/cjs/api');
  const { isHostedQASimulator } = loadTs(
    '../../apps/mobile/e2e/fresh-install.ts',
    __filename
  );
  const id = '11111111-2222-3333-4444-555555555555';
  const env = {
    GITHUB_ACTIONS: 'true',
    RUNNER_ENVIRONMENT: 'github-hosted',
    RUNNER_OS: 'macOS',
    MINTENANCE_AGENCY_DEVICE_QA: '1',
    EXPO_PUBLIC_ENVIRONMENT: 'staging',
    DETOX_IOS_UDID: id,
  };
  assert.equal(isHostedQASimulator(id, env), true);
  for (const key of Object.keys(env)) {
    assert.equal(isHostedQASimulator(id, { ...env, [key]: 'other' }), false);
  }
  assert.equal(
    isHostedQASimulator('booted', { ...env, DETOX_IOS_UDID: 'booted' }),
    false
  );
});

test('photo fixtures fail closed on missing credentials or shared payment logins', () => {
  const { require: loadTs } = require('tsx/cjs/api');
  const { fixtureLogin } = loadTs(
    '../../apps/mobile/e2e/helpers.ts',
    __filename
  );
  for (const role of ['HOMEOWNER', 'CONTRACTOR']) {
    const env = {
      ['MOBILE_E2E_' + role + '_EMAIL']: 'pay@example.test',
      ['MOBILE_E2E_' + role + '_PASSWORD']: 'pay-only',
    };
    assert.throws(
      () => fixtureLogin(role, 'photos', env),
      /Missing staging fixture/
    );
    env['MOBILE_E2E_PHOTO_' + role + '_PASSWORD'] = 'image-only';
    env['MOBILE_E2E_PHOTO_' + role + '_EMAIL'] = ' PAY@example.test ';
    assert.throws(() => fixtureLogin(role, 'photos', env), /separate/);
    env['MOBILE_E2E_PHOTO_' + role + '_EMAIL'] = 'image@example.test';
    assert.equal(fixtureLogin(role, 'standard', env).email, 'pay@example.test');
    assert.deepEqual(fixtureLogin(role, 'photos', env), {
      email: 'image@example.test',
      password: 'image-only',
    });
  }
});

test('a fresh session defers optional prompts and requires the right dashboard', async (t) => {
  // Model the visible surface for each step without using a device or network.
  const { require: loadTs } = require('tsx/cjs/api');
  const match = (value) => value;
  const state = { prompts: [], roleAction: 'Post a job' };
  const selected = [];
  let tapFailure = null;
  const visible = (value) => {
    const next = state.prompts[0];
    if (value instanceof RegExp) return next && value.test(next);
    if (value === 'Not Now') return next === value;
    if (
      value === 'home-screen' ||
      value === 'dashboard-heading' ||
      value === state.roleAction
    )
      return !next;
    return [
      'Sign in to an existing account',
      'login-screen',
      'email-input',
      'password-input',
      'login-submit',
    ].includes(value);
  };
  const globals = {
    device: { getPlatform: () => 'ios', disableSynchronization() {} },
    by: {
      id: (id) => (id === 'tab-primary-action' ? state.roleAction : id),
      text: match,
      label: match,
    },
    element: (value) => ({
      value,
      clearText() {},
      typeText() {},
      tapReturnKey() {},
      tap() {
        assert.ok(visible(value));
        if (value instanceof RegExp || value === 'Not Now') {
          if (tapFailure) {
            const message = tapFailure;
            tapFailure = null;
            throw new Error(message);
          }
          selected.push(state.prompts.shift());
        }
      },
    }),
    waitFor: ({ value }) => ({
      toHaveLabel: (label) => ({
        withTimeout() {
          if (label !== value) throw new Error('Unexpected action label');
        },
      }),
      toExist: () => ({
        withTimeout() {
          if (!visible(value) && value !== 'home-screen')
            throw new Error('Private matcher details');
        },
      }),
      toBeVisible: () => ({
        withTimeout() {
          if (!visible(value)) throw new Error('Not visible: ' + value);
        },
      }),
    }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(global, key);
    global[key] = value;
    t.after(() =>
      original
        ? Object.defineProperty(global, key, original)
        : delete global[key]
    );
  }
  const { loginAsHomeowner, visibleControls } = loadTs(
    '../../apps/mobile/e2e/helpers.ts',
    __filename
  );
  assert.deepEqual(
    visibleControls(
      '<View id="home-screen" text="private@example.test, sensitive text"/>'
    ),
    ['home-screen']
  );
  const originalEnv = process.env;
  process.env = {
    ...originalEnv,
    MOBILE_E2E_HOMEOWNER_EMAIL: 'synthetic@example.test',
    MOBILE_E2E_HOMEOWNER_PASSWORD: 'synthetic',
  };
  t.after(() => {
    process.env = originalEnv;
  });
  t.mock.method(console, 'info', () => {});
  const prompts = [
    'Skip onboarding',
    'Skip for now',
    'Not now',
    'Not Now',
    'Skip setup for now',
    'Explore the app first',
  ];
  state.prompts = [...prompts];
  tapFailure = 'View is not hittable at its visible point';
  await loginAsHomeowner();
  assert.deepEqual(selected, prompts);
  await loginAsHomeowner();
  assert.deepEqual(selected, prompts);
  state.prompts = ['Not now'];
  tapFailure = 'Unrelated error';
  await assert.rejects(loginAsHomeowner(), /Unrelated error/);
  assert.deepEqual(state.prompts, ['Not now']);
  state.prompts = [];
  let clock = 0;
  t.mock.method(Date, 'now', () => (clock += 10000));
  state.roleAction = 'Find jobs';
  await assert.rejects(loginAsHomeowner(), /Unexpected action label/);
  const reports = () =>
    console.info.mock.calls.map(({ arguments: args }) => args.join(' '));
  assert.ok(
    reports().includes('First launch marker: primary-action (visible)')
  );
  state.prompts = ['Enable'];
  await assert.rejects(loginAsHomeowner(), /Not visible: dashboard-heading/);
  assert.ok(
    reports().includes('First launch marker: home-screen (mounted only)')
  );
  assert.doesNotMatch(reports().join(' '), /Private matcher|synthetic/);
  assert.deepEqual(selected, prompts);
});

test('offline Android login keeps polling through cache writes and verifies the role', async (t) => {
  const { require: loadTs } = require('tsx/cjs/api');
  const { submitFixtureLogin } = loadTs(
    '../../apps/mobile/e2e/helpers.ts',
    __filename
  );
  const sync = [];
  const checks = [];
  const visible = new Set([
    'login-submit',
    'dashboard-heading',
    'tab-primary-action',
  ]);
  const globals = {
    device: {
      getPlatform: () => 'android',
      disableSynchronization: () => sync.push('disable'),
      enableSynchronization: () => sync.push('enable'),
    },
    by: { id: (id) => id, text: (text) => text, label: (label) => label },
    element: (id) => ({
      id,
      clearText() {},
      typeText() {},
      tap() {
        assert.equal(id, 'login-submit');
      },
    }),
    waitFor: ({ id }) => ({
      toBeVisible: () => ({
        whileElement: () => ({ scroll: () => assert.equal(id, 'login-submit') }),
        withTimeout() {
          if (!visible.has(id)) throw new Error('Not visible');
          checks.push(id);
        },
      }),
      toExist: () => ({ withTimeout: () => checks.push(id) }),
      toHaveLabel: (label) => ({
        withTimeout: () => checks.push([id, label]),
      }),
    }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(global, key);
    global[key] = value;
    t.after(() =>
      original
        ? Object.defineProperty(global, key, original)
        : delete global[key]
    );
  }
  const previous = process.env;
  process.env = {
    ...previous,
    MOBILE_E2E_HOMEOWNER_EMAIL: 'synthetic@example.test',
    MOBILE_E2E_HOMEOWNER_PASSWORD: 'synthetic',
  };
  t.after(() => {
    process.env = previous;
  });
  t.mock.method(console, 'info', () => {});
  await submitFixtureLogin('HOMEOWNER', 'standard', 'already-disabled');
  assert.deepEqual(sync, []);
  assert.deepEqual(checks.slice(-4), [
    'home-screen',
    'dashboard-heading',
    'tab-primary-action',
    ['tab-primary-action', 'Post a job'],
  ]);
  await submitFixtureLogin('HOMEOWNER');
  assert.deepEqual(sync, ['disable', 'enable']);
});

test('the held payment matches one labelled button even with a matching Android text child', (t) => {
  const { require: loadTs } = require('tsx/cjs/api');
  const { paymentHoldControl } = loadTs('../../apps/mobile/e2e/helpers.ts', __filename);
  const text = { text: 'Payment on hold' };
  const button = { label: 'Payment on hold', children: [text] };
  let platform = 'android';
  const globals = {
    device: { getPlatform: () => platform },
    by: {
      text: (title) => (view) => view.text === title,
      label: (title) => {
        const match = (view) =>
          view.label === title || (platform === 'android' && view.text === title);
        match.withDescendant = (child) => (view) =>
          match(view) && !!view.children?.some(child);
        return match;
      },
    },
    element: (matcher) => [button, text].filter(matcher),
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = global[key];
    t.after(() => {
      if (previous === undefined) delete global[key];
      else global[key] = previous;
    });
    global[key] = value;
  }
  assert.deepEqual(paymentHoldControl(), [button]);
  text.text = 'Another action';
  assert.deepEqual(paymentHoldControl(), []);
  platform = 'ios';
  button.children = [];
  assert.deepEqual(paymentHoldControl(), [button]);
});

test('tab badges and card titles select the intended native control', async (t) => {
  const { require: loadTs } = require('tsx/cjs/api');
  const { tabButton, expectAssignedJob } = loadTs(
    '../../apps/mobile/e2e/helpers.ts',
    __filename
  );
  const identity = (value) => value;
  t.after(() => {
    for (const key of ['by', 'element', 'waitFor']) delete global[key];
  });
  global.by = { label: identity, id: identity };
  global.element = identity;
  global.waitFor = () => ({
    toExist: () => ({ withTimeout() {} }),
    toBeVisible: () => ({ whileElement: () => ({ scroll() {} }) }),
  });
  for (const tab of ['Profile', 'Messages']) {
    const matcher = tabButton(tab);
    assert.match(tab + ' tab', matcher);
    assert.match(tab + ' tab, 14 unread', matcher);
    assert.doesNotMatch(tab + ' tab, something else', matcher);
  }
  for (const [kind, title] of [
    ['standard', '[QA] Staging kitchen tap repair'],
    ['photos', '[QA] Photo workflow'],
  ]) {
    const card = await expectAssignedJob(kind);
    assert.match(title + ', Test location', card);
    assert.doesNotMatch(title, card);
    assert.doesNotMatch(title + ' copy, Test location', card);
  }
});

test('public diagnostics cannot turn a missing signed-in suite green', (t) => {
  t.mock.method(console, 'error', () => {});
  const run = t.mock.fn(() => ({ status: 0 }));
  const args = ['npx', 'detox', 'test'];
  const fixtures = {
    MOBILE_E2E_HOMEOWNER_EMAIL: 'homeowner@example.test',
    MOBILE_E2E_HOMEOWNER_PASSWORD: 'fixture',
    MOBILE_E2E_CONTRACTOR_EMAIL: 'contractor@example.test',
    MOBILE_E2E_CONTRACTOR_PASSWORD: 'fixture',
  };
  assert.equal(
    runAcceptance(args, { ...fixtures, MOBILE_E2E_HOMEOWNER_EMAIL: '' }, run),
    1
  );
  assert.ok(
    run.mock.calls[0].arguments[1].includes(
      '--testNamePattern=Public authentication'
    )
  );
  assert.equal(runAcceptance(args, fixtures, run), 0);
  assert.deepEqual(run.mock.calls[1].arguments[1], ['detox', 'test']);
  const full = { ...fixtures, MOBILE_E2E_AUTH_FIRST: '1' };
  const failed = t.mock.fn(() => ({ status: 1 }));
  assert.equal(runAcceptance(args, full, failed), 1);
  assert.equal(failed.mock.callCount(), 1);
  assert.equal(runAcceptance(args, full, run), 0);
  assert.deepEqual(
    run.mock.calls.slice(2).map((c) => c.arguments[1].at(-1)),
    [
      '--testPathPattern=/auth[.]test[.]ts$',
      '--testPathIgnorePatterns=/auth[.]test[.]ts$',
    ]
  );
  const partial = t.mock.fn(() => ({
    status: partial.mock.callCount() === 0 ? 0 : 1,
  }));
  assert.equal(runAcceptance(args, full, partial), 1);
  assert.equal(partial.mock.callCount(), 2);
  assert.equal(
    runAcceptance(args, fixtures, () => ({ status: 2 })),
    2
  );
});

test('both device jobs select embedded staging builds with the same relay', () => {
  const workflow = yaml.load(
    fs.readFileSync(
      path.join(__dirname, '../../.github/workflows/mobile-tests.yml'),
      'utf8'
    )
  );
  const ci = yaml.load(
    fs.readFileSync(
      path.join(__dirname, '../../.github/workflows/ci-cd.yml'),
      'utf8'
    )
  );
  for (const [platform, job] of [
    ['android', workflow.jobs['e2e-android']],
    ['android', ci.jobs['mobile-pr-smoke']],
    ['ios', workflow.jobs['e2e-ios']],
  ]) {
    const { env, steps } = job;
    assert.ok(
      !steps.some((step) => step.with?.path?.includes('mobile/artifacts'))
    );
    if (platform === 'ios') {
      const boot = steps.findIndex((step) =>
        step.run?.includes('simctl bootstatus')
      );
      const test = steps.findIndex((step) => step.run?.includes('detox test '));
      assert.ok(boot >= 0 && boot < test && !steps[boot].env);
    }
    const roles = ['HOMEOWNER', 'CONTRACTOR'];
    if (job !== ci.jobs['mobile-pr-smoke'])
      roles.push('PHOTO_HOMEOWNER', 'PHOTO_CONTRACTOR');
    for (const role of roles) {
      for (const field of ['EMAIL', 'PASSWORD']) {
        const key = 'MOBILE_E2E_' + role + '_' + field;
        assert.equal(env[key], undefined);
        const consumers = steps.filter((step) => step.env?.[key]);
        assert.equal(consumers.length, 1);
        const stage = consumers[0];
        assert.match(stage.run || stage.with?.script, /detox test /);
        assert.equal(stage.env[key], '${{ secrets.' + key + ' }}');
      }
    }
    if (platform === 'android') {
      const emulator = steps.find((step) =>
        step.uses?.startsWith('reactivecircus/android-emulator-runner@')
      );
      assert.equal(emulator.with['force-avd-creation'], true);
      assert.equal(emulator.with.target, 'default');
      const commands = emulator.with.script.trim().split('\n');
      const check = commands.indexOf(
        'python3 scripts/ci/smoke-android-qa.py --detox'
      );
      assert.ok(check >= 0 && commands[check + 1].includes('detox test '));
      assert.ok(steps.some((step) => step.run?.includes('./gradlew --stop')));
      assert.equal(emulator.with['ram-size'], '3072M');
      assert.equal(emulator.with.cores, 2);
      assert.match(emulator.with.script, /adb -e wait-for-device/);
      assert.match(emulator.with.script, /adb -e shell svc power stayon true/);
      assert.ok(
        !steps.some((step) => step.with?.path?.includes('.android\/avd'))
      );
      const java = steps.find((step) =>
        step.uses?.startsWith('actions/setup-java@')
      );
      assert.equal(java?.with['java-version'], '17');
      assert.ok(
        steps.some((step) => step.run?.includes('node e2e/prepare-android.cjs'))
      );
    }
    assert.equal(env.MINTENANCE_AGENCY_DEVICE_QA, '1');
    assert.equal(env.EXPO_PUBLIC_ENVIRONMENT, 'staging');
    assert.equal(env.EXPO_PUBLIC_USE_MOCK, 'false');
    assert.equal(
      env.EXPO_PUBLIC_MOBILE_API_GATEWAY_URL,
      env.EXPO_PUBLIC_SUPABASE_URL + '/functions/v1/mobile-api-relay'
    );
    assert.match(
      env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY,
      /PUBLISHABLE_KEY_TEST/
    );
    const commands = steps
      .map((step) => step.run || step.with?.script || '')
      .join('\n');
    for (const action of ['build', 'test']) {
      const config =
        platform === 'android' ? 'android.att.release' : 'ios.sim.release';
      assert.ok(
        commands.includes(
          'detox ' + action + ' -C ./e2e/detox.ci.cjs -c ' + config
        )
      );
    }
  }
});

test('Detox builds only the app and its release instrumentation', () => {
  const config = fs.readFileSync(
    path.join(__dirname, '../../apps/mobile/e2e/detox.ci.cjs'),
    'utf8'
  );
  assert.match(
    config,
    /gradlew :app:assembleRelease :app:assembleReleaseAndroidTest -DtestBuildType=release/
  );
  assert.match(config, /androidTest\/release\/app-release-androidTest\.apk/);
});

test('instruments the Expo-generated namespace exactly once and keeps non-local cleartext blocked', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'detox-fixture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const xml = path.join(root, 'app/src/main/res/xml');
  fs.mkdirSync(xml, { recursive: true });
  const policy = path.join(xml, 'network_security_config.xml');
  fs.copyFileSync(
    path.join(
      __dirname,
      '../../apps/mobile/plugins/android-security/xml/network_security_config.xml'
    ),
    policy
  );
  const app = path.join(root, 'app/build.gradle');
  const properties = path.join(root, 'gradle.properties');
  fs.writeFileSync(
    properties,
    'org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8\n'
  );
  const input =
    'android {\n    namespace "com.helloworld"\n    defaultConfig { }\n}';
  const configure = (name) =>
    AndroidConfig.Package.setPackageInBuildGradle(
      { android: { package: name } },
      input
    );
  fs.writeFileSync(app, configure('com.other.app'));
  assert.throws(() => prepareAndroid(root), /freshly generated/);
  fs.writeFileSync(app, configure('com.mintenance.app'));
  prepareAndroid(root);
  assert.match(
    fs.readFileSync(properties, 'utf8'),
    /-Xmx3072m -XX:MaxMetaspaceSize=1536m -Dfile.encoding=UTF-8/
  );
  assert.match(
    fs.readFileSync(app, 'utf8'),
    /testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"/
  );
  const gradle = fs.readFileSync(app, 'utf8');
  assert.match(
    gradle,
    /^\s*implementation "androidx\.concurrent:concurrent-futures-ktx:1\.2\.0"$/m
  );
  assert.match(gradle, /release\.proguardFile .*proguard-rules-app\.pro/);
  assert.ok(
    fs.existsSync(
      path.join(
        root,
        'app/src/androidTest/java/com/mintenance/app/DetoxTest.java'
      )
    )
  );
  const configured = fs.readFileSync(policy, 'utf8');
  assert.match(configured, /base-config cleartextTrafficPermitted="false"/);
  assert.deepEqual(
    [...configured.matchAll(/<domain\b[^>]*>[^<]+<\/domain>/g)].map(
      (match) => match[0]
    ),
    [
      '<domain includeSubdomains="false">localhost</domain>',
      '<domain includeSubdomains="false">127.0.0.1</domain>',
    ]
  );
  assert.throws(() => prepareAndroid(root), /freshly generated/);
});

test('Metro selects the native signup editor on iOS and shared input on Android', async () => {
  // Metro tries each extension in order, even before a platform-specific
  // match on a later extension. Compiling a pod alone does not select it.
  const { resolve } = require('metro-resolver');
  const { resolver } = await require('../../apps/mobile/metro.config.js');
  const dir = path.resolve(
    __dirname,
    '../../apps/mobile/src/screens/register/components'
  );
  const context = {
    ...resolver,
    assetExts: new Set(resolver.assetExts),
    originModulePath: path.join(dir, 'WizardStep1Identity.tsx'),
    getPackageForModule: () => null,
    preferNativePlatform: true,
    fileSystemLookup: (file) =>
      fs.existsSync(file)
        ? { exists: true, type: 'f', realPath: file }
        : { exists: false },
  };
  const editor = (platform) =>
    path.basename(resolve(context, './SignupEditor', platform).filePath);
  assert.equal(editor('ios'), 'SignupEditor.ios.tsx');
  assert.equal(editor('android'), 'SignupEditor.tsx');
});


test('offline setup isolates timeouts and redacts failed credentials',async(t)=>{
  const { require:loadTs }=require('tsx/cjs/api');
  const {offlineStage}=loadTs('../../apps/mobile/e2e/fresh-install.ts',__filename);
  const log=t.mock.method(console,'info',()=>{});
  const report=t.mock.fn();
  const once=t.mock.fn(async()=>{throw new Error('private-input');});
  await assert.rejects(offlineStage('login',500,once,report),/^Error: Offline setup login failed after \d+ ms$/);
  await assert.rejects(offlineStage('launch',5,()=>new Promise(()=>{}),report),/launch timed out/);
  await offlineStage('reachability',500,async()=>{},report);
  assert.equal(once.mock.callCount(),1);
  assert.equal(report.mock.callCount(),2);
  assert.doesNotMatch(JSON.stringify(log.mock.calls),/private-input/);
});
