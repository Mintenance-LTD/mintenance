const fs = require('node:fs');
const path = require('node:path');

function applyExpoTarCompatibility(root, packages) {
  if (!packages['node_modules/tar']?.version.startsWith('8.')) return;

  const original =
    'await pipeline(stream, transformStream, (0, _tar().extract)({';
  const patched =
    'await pipeline(stream, transformStream, (input) => (0, _tar().extract)({\n' +
    '        input,';

  // Expo SDK 54 expects tar 7 to return a writable extractor. Keep the existing
  // pipeline and checksum, and pass its input to the patched tar 8 extractor.
  for (const [location, metadata] of Object.entries(packages)) {
    if (!location.endsWith('/@expo/cli') || metadata.version !== '54.0.28')
      continue;
    const file = path.join(root, location, 'build/src/utils/npm.js');
    if (!fs.existsSync(file)) continue;
    const source = fs.readFileSync(file, 'utf8');
    if (source.includes(patched)) continue;
    if (!source.includes(original)) {
      throw new Error(
        'Expo SDK 54 tar compatibility patch could not be applied'
      );
    }
    fs.writeFileSync(file, source.replace(original, patched));
  }
}

// Expo SDK 54 pins 0.50.3. Match Swift's signed Int in the Objective-C
// forward declaration for Xcode 26. Remove when Expo adopts the upstream fix.
// https://github.com/stripe/stripe-react-native/issues/2357
function applyStripeInteropCompatibility(root, packages) {
  for (const [location, metadata] of Object.entries(packages)) {
    if (
      !location.endsWith('/@stripe/stripe-react-native') ||
      metadata.version !== '0.50.3'
    )
      continue;
    const directory = path.join(root, location);
    const header = path.join(directory, 'ios/StripeSwiftInterop.h');
    if (!fs.existsSync(header)) continue;
    const installed = JSON.parse(
      fs.readFileSync(path.join(directory, 'package.json'), 'utf8')
    );
    if (installed.version !== metadata.version)
      throw new Error('Stripe installation does not match the lockfile');
    const original = 'typedef NS_ENUM(NSUInteger, STPPaymentStatus);';
    const fixed = 'typedef NS_ENUM(NSInteger, STPPaymentStatus);';
    const source = fs.readFileSync(header, 'utf8');
    if (source.includes(fixed)) continue;
    if (!source.includes(original))
      throw new Error('Unrecognized Stripe payment status declaration');
    fs.writeFileSync(header, source.replace(original, fixed));
  }
}

// Detox 20 and its logger still import the v1 entry points. Use the Node
// stream factories from v3. Keep the same record format and error handling.
function applyTestLogCompatibility(root, packages) {
  if (packages['node_modules/stream-json']?.version !== '3.9.0') return;
  for (const [location, metadata] of Object.entries(packages)) {
    const isDetox =
      location.endsWith('/detox') && metadata.version === '20.51.4';
    const isLogger =
      location.endsWith('/bunyamin') && metadata.version === '1.6.3';
    if (!isDetox && !isLogger) continue;
    const manifest = path.join(root, location, 'package.json');
    if (!fs.existsSync(manifest)) continue;
    if (
      JSON.parse(fs.readFileSync(manifest, 'utf8')).version !== metadata.version
    ) {
      throw new Error(
        location +
          ' installation does not match the lockfile. Run npm ci before applying patches.'
      );
    }
    const files = isDetox
      ? ['src/logger/utils/streams/DetoxJSONLParser.js']
      : ['dist/index.umd.js', 'dist/index.mjs'];
    for (const relative of files) {
      const file = path.join(root, location, relative);
      if (!fs.existsSync(file)) continue;
      const source = fs.readFileSync(file, 'utf8');
      const patched = isDetox
        ? source
            .replace(
              "require('stream-json/jsonl/Parser')",
              "require('stream-json/jsonl/parser.js').default"
            )
            .replace('JsonlParser.make(', 'JsonlParser.asStream(')
        : source
            .replaceAll(
              'stream-json/streamers/StreamArray.js',
              'stream-json/streamers/stream-array.js'
            )
            .replace('.withParser()', '.withParserAsStream()');
      if (
        !patched.includes(
          isDetox ? 'JsonlParser.asStream(' : '.withParserAsStream()'
        )
      ) {
        throw new Error('Unexpected JSON log reader in ' + location);
      }
      if (patched !== source) fs.writeFileSync(file, patched);
    }
  }
}

function applyPatches(root = path.resolve(__dirname, '..')) {
  const lock = JSON.parse(
    fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')
  );
  // Check the complete patch target set before modifying even the first file.
  // Development-only packages can be omitted in production installations.
  for (const [location, metadata] of Object.entries(lock.packages)) {
    if (
      !/\/node_modules\/(?:@expo\/cli|@stripe\/stripe-react-native|tar|stream-json|bunyamin|detox)$/.test(
        '/' + location
      )
    )
      continue;
    const manifest = path.join(root, location, 'package.json');
    if (!fs.existsSync(manifest)) {
      if (metadata.optional || metadata.dev) continue;
      throw new Error(location + ' is missing. Run npm ci.');
    }
    if (
      JSON.parse(fs.readFileSync(manifest, 'utf8')).version !== metadata.version
    )
      throw new Error(
        location + ' installation does not match the lockfile. Run npm ci.'
      );
  }
  const entries = Object.entries(lock.packages).filter(([location]) =>
    location.endsWith('/zod')
  );
  if (!entries.length) throw new Error('Zod is missing from the lockfile');
  for (const [location, metadata] of entries) {
    if (metadata.version !== '4.6.7')
      throw new Error('Unreviewed Zod version: ' + metadata.version);
    const installed = JSON.parse(
      fs.readFileSync(path.join(root, location, 'package.json'), 'utf8')
    );
    if (installed.version !== metadata.version)
      throw new Error('Zod installation does not match the lockfile');
  }
  applyTestLogCompatibility(root, lock.packages);
  applyExpoTarCompatibility(root, lock.packages);
  applyStripeInteropCompatibility(root, lock.packages);
}
module.exports = { applyPatches, applyStripeInteropCompatibility };
if (require.main === module) applyPatches();
