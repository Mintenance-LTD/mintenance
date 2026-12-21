const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { applyPatches } = require('./apply-security-patches.cjs');
require('./audit-policy.test.cjs');
require('./glob-security.test.cjs');

applyPatches();

test('Expo extracts templates with patched tar while preserving the checksum and filenames', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mintenance-expo-template-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'package');
  const output = path.join(root, 'output');
  const archive = path.join(root, 'template.tgz');
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'gitignore'), 'node_modules/\n');
  await fs.writeFile(path.join(source, 'excluded.txt'), 'excluded');

  const cli = path.dirname(require.resolve('@expo/cli/package.json'));
  const cliRequire = createRequire(path.join(cli, 'package.json'));
  await cliRequire('tar').create({ cwd: root, file: archive, gzip: true }, ['package']);
  const { extractLocalNpmTarballAsync } = cliRequire('./build/src/utils/npm.js');
  const checksum = await extractLocalNpmTarballAsync(archive, {
    cwd: output,
    checksumAlgorithm: 'sha256',
    filter: (entry) => entry !== 'package/excluded.txt',
  });

  assert.equal(checksum, createHash('sha256').update(await fs.readFile(archive)).digest('hex'));
  assert.equal(await fs.readFile(path.join(output, '.gitignore'), 'utf8'), 'node_modules/\n');
  assert.deepEqual(await fs.readdir(output), ['.gitignore']);
});

test('all locked PostCSS copies retain the reviewed security override', () => {
  const lock = require('../package-lock.json');
  const copies = Object.entries(lock.packages).filter(([name]) =>
    name.endsWith('/postcss')
  );
  assert.ok(copies.length > 0);
  for (const [name, pkg] of copies) {
    assert.equal(pkg.version, '8.5.28', name);
  }
  const metroRequire = createRequire(require.resolve('@expo/metro-config'));
  assert.equal(metroRequire('postcss/package.json').version, '8.5.28');
});

for (const consumer of ['@google-cloud/storage', 'gaxios', 'teeny-request']) {
  test(`${consumer} resolves patched UUID with its existing CommonJS v4 API`, () => {
    const localRequire = createRequire(require.resolve(consumer));
    assert.equal(localRequire('uuid/package.json').version, '11.1.1');
    const uuid = localRequire('uuid');
    assert.equal(uuid.validate(uuid.v4()), true);
    assert.equal(uuid.version(uuid.v4()), 4);
    assert.doesNotThrow(() => require(consumer));
  });
}

test('Metro patch release reads image assets without the vulnerable image-size package', () => {
  assert.equal(require('metro/package.json').version, '0.83.8');
  const expoMetroRequire = createRequire(
    require.resolve('@expo/metro/package.json')
  );
  assert.equal(expoMetroRequire('metro/package.json').version, '0.83.8');
  const { getAssetSize } = require('metro/private/Assets');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0l8AAAAASUVORK5CYII=',
    'base64'
  );
  assert.deepEqual(getAssetSize('png', png, 'security-fixture.png'), {
    width: 1,
    height: 1,
  });
  const lock = require('../package-lock.json');
  assert.equal(
    Object.keys(lock.packages).some((p) => p.endsWith('/image-size')),
    false
  );
});

test('app and release CLI both resolve the reviewed plist parser', () => {
  for (const file of ['../package-lock.json', '../tools/eas-cli/package-lock.json']) {
    const packages = require(file).packages;
    const parsers = Object.keys(packages).filter((key) => key.endsWith('node_modules/plist'));
    assert.ok(parsers.length, file);
    for (const key of parsers) assert.equal(packages[key].version, '5.0.1', key);
  }
});

test('Xcode tooling can round-trip a notification-enabled Info.plist', () => {
  const xcodeRequire = createRequire(require.resolve('xcode'));
  const plist = xcodeRequire('simple-plist');
  const fixture = {
    CFBundleDisplayName: 'Ménage & Co',
    UIBackgroundModes: ['remote-notification'],
    Feature: { enabled: true, count: 5 },
  };
  const parsed = plist.parse(plist.stringify(fixture));
  assert.deepEqual(JSON.parse(JSON.stringify(parsed)), fixture);
});

test('the installed DOM implementation can parse and serialise HTML', () => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<p>Owner &amp; contractor</p>');
  try {
    assert.equal(dom.window.document.querySelector('p').textContent, 'Owner & contractor');
    assert.match(dom.serialize(), /Owner &amp; contractor/);
  } finally {
    dom.window.close();
  }
});

test('Detox reads JSON lines with the patched Node stream parser', async () => {
  const mobileRequire = createRequire(require.resolve('../apps/mobile/package.json'));
  const Parser = mobileRequire('detox/src/logger/utils/streams/DetoxJSONLParser');
  const { readable, writable } = new Parser({ debug() {} }).createTransformer();
  const records = [];
  writable.end('{"event":"open"}\n{"event":"close"}\n');
  for await (const record of readable) records.push(record.value.event);
  assert.deepEqual(records, ['open', 'close']);
});
