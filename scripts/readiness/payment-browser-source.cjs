const fs = require('node:fs');
const path = require('node:path');

// Next dev is a separate process from Vitest. Run a disposable sibling copy
// with the same aliases and dependency tree, leaving the checkout untouched.
function paymentBrowserSource(root) {
  const web = path.join(root, 'apps/web');
  const directory = fs.mkdtempSync(path.join(root, 'output/payment-browser-'));
  const cleanup = () => fs.rmSync(directory, { recursive: true, force: true });
  try {
    const exclude = new Set([
      'node_modules', '.next', '.vercel', 'coverage', 'playwright-report', 'test-results',
    ]);
    fs.cpSync(web, directory, {
      recursive: true,
      filter(file) {
        const name = path.basename(file);
        return !exclude.has(name) && !name.startsWith('.env');
      },
    });
    const modules = path.join(web, 'node_modules');
    if (fs.existsSync(modules)) {
      fs.symlinkSync(modules, path.join(directory, 'node_modules'), 'dir');
    }
    const config = path.join(directory, 'tsconfig.json');
    const ts = JSON.parse(fs.readFileSync(config, 'utf8'));
    ts.compilerOptions.paths = {
      '@/lib/stripe': ['./test/integration/isolated-stripe.ts'],
      ...ts.compilerOptions.paths,
    };
    fs.writeFileSync(config, JSON.stringify(ts, null, 2));
    return { directory, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

module.exports = { paymentBrowserSource };
