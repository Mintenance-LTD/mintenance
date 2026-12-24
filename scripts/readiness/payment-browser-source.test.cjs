const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');
const { paymentBrowserSource } = require('./payment-browser-source.cjs');

test('only the disposable Next server routes payment writes to the isolated client', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mint-qa-source-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const web = path.join(root, 'apps/web');
  fs.mkdirSync(path.join(root, 'output'));
  const source = path.resolve(__dirname, '../../apps/web');
  for (const file of [
    'tsconfig.json',
    'lib/stripe.ts',
    'lib/stripe/preview.ts',
    'test/integration/isolated-stripe.ts',
  ]) {
    fs.mkdirSync(path.dirname(path.join(web, file)), { recursive: true });
    fs.copyFileSync(path.join(source, file), path.join(web, file));
  }
  fs.writeFileSync(path.join(web, '.env.local'), 'synthetic');
  const { directory, cleanup } = paymentBrowserSource(root);
  const resolve = (base, specifier) => {
    const config = ts.readConfigFile(path.join(base, 'tsconfig.json'), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, base);
    return ts.resolveModuleName(
      specifier, path.join(base, 'app/route.ts'), parsed.options, ts.sys
    ).resolvedModule.resolvedFileName.replaceAll('\\', '/');
  };
  assert.ok(resolve(directory, '@/lib/stripe').endsWith('test/integration/isolated-stripe.ts'));
  assert.ok(resolve(directory, '@/lib/stripe/preview').endsWith('lib/stripe/preview.ts'));
  assert.ok(resolve(web, '@/lib/stripe').endsWith('lib/stripe.ts'));
  assert.equal(fs.existsSync(path.join(directory, '.env.local')), false);
  cleanup();
  assert.equal(fs.existsSync(directory), false);
  assert.equal(fs.existsSync(path.join(web, 'lib/stripe.ts')), true);
});
