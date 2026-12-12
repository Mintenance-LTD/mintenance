const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  applyStripeInteropCompatibility,
} = require('./apply-security-patches.cjs');

test('the Expo 54 Stripe bridge matches Swift Int and leaves other declarations alone', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stripe-interop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const location = 'node_modules/@stripe/stripe-react-native';
  const directory = path.join(root, location);
  fs.mkdirSync(path.join(directory, 'ios'), { recursive: true });
  const header = path.join(directory, 'ios/StripeSwiftInterop.h');
  const packages = { [location]: { version: '0.50.3' } };
  fs.writeFileSync(
    path.join(directory, 'package.json'),
    JSON.stringify(packages[location])
  );
  const source =
    'typedef NS_ENUM(NSUInteger, Other);\ntypedef NS_ENUM(NSUInteger, STPPaymentStatus);';
  fs.writeFileSync(header, source);
  applyStripeInteropCompatibility(root, { [location]: { version: '0.61.0' } });
  assert.equal(fs.readFileSync(header, 'utf8'), source);
  applyStripeInteropCompatibility(root, packages);
  applyStripeInteropCompatibility(root, packages);
  assert.equal(
    fs.readFileSync(header, 'utf8'),
    source.replace('NSUInteger, STP', 'NSInteger, STP')
  );
  fs.writeFileSync(header, 'unknown declaration');
  assert.throws(
    () => applyStripeInteropCompatibility(root, packages),
    /Unrecognized Stripe/
  );
});
