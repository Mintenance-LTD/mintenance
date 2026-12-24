const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { measure } = require('../../apps/web/scripts/measure-bundle-size.js');

test('counts the real runtime and deduplicated route chunks and rejects missing, empty and oversized assets', (t) => {
  const build = fs.mkdtempSync(path.join(os.tmpdir(), 'route-budget-'));
  t.after(() => fs.rmSync(build, { recursive: true, force: true }));
  const write = (name, content) => {
    const file = path.join(build, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const run = (limit) => measure(build, ['/page'], limit);
  write('build-manifest.json', '{}');
  assert.throws(() => run(), /Missing App Router/);
  write(
    'build-manifest.json',
    JSON.stringify({ rootMainFiles: ['static/chunks/runtime.js'] })
  );
  assert.throws(() => run(), /ENOENT/);
  const manifest = (chunks) =>
    write(
      'server/app/page_client-reference-manifest.js',
      'globalThis.__RSC_MANIFEST["/page"]=' +
        JSON.stringify({ clientModules: { module: { chunks } } }) +
        ';'
    );
  manifest([]);
  assert.throws(() => run(), /No client chunks/);
  manifest([
    '1',
    'static/chunks/app/%5Bid%5D.js',
    '1',
    'static/chunks/app/%5Bid%5D.js',
  ]);
  write('static/chunks/runtime.js', 'runtime');
  assert.throws(() => run(), /ENOENT/);
  write('static/chunks/app/[id].js', '');
  assert.throws(() => run(), /Empty asset/);
  write('static/chunks/app/[id].js', 'page');
  assert.equal(run()[0].bytes, 11);
  assert.equal(run()[0].pass, true);
  assert.equal(run(1)[0].pass, false);
});

test('separates ancestor pages from layouts, shared modules and the actual payment route', (t) => {
  const build = fs.mkdtempSync(path.join(os.tmpdir(), 'nested-route-budget-'));
  t.after(() => fs.rmSync(build, { recursive: true, force: true }));
  const route = '/jobs/[id]/payment/page';
  const write = (name, content) => {
    const file = path.join(build, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const chunk = (name) => 'static/chunks/' + name + '.js';
  const group = (...names) => ({
    chunks: names.flatMap((n, i) => [String(i), chunk(n)]),
  });
  const modules = {
    home: group('app/page-aaa'),
    jobs: group('shared', 'app/jobs/page-aaa'),
    detail: group('other', 'app/jobs/%5Bid%5D/page-bbb'),
    layout: group('app/layout-ccc', 'shared'),
    loading: group('app/jobs/loading-ddd'),
    payment: group('shared', 'checkout', 'app/jobs/%5Bid%5D/payment/page-eee'),
  };
  write(
    'build-manifest.json',
    JSON.stringify({ rootMainFiles: [chunk('runtime')] })
  );
  const save = () =>
    write(
      'server/app' + route + '_client-reference-manifest.js',
      'globalThis.__RSC_MANIFEST[' +
        JSON.stringify(route) +
        ']=' +
        JSON.stringify({ clientModules: modules }) +
        ';'
    );
  for (const n of [
    'runtime',
    'shared',
    'app/layout-ccc',
    'app/jobs/loading-ddd',
    'checkout',
    'app/jobs/[id]/payment/page-eee',
  ])
    write(chunk(n), 'X');
  save();
  assert.equal(measure(build, [route])[0].bytes, 6);
  delete modules.payment;
  save();
  assert.throws(() => measure(build, [route]), /Missing page entry/);
});
