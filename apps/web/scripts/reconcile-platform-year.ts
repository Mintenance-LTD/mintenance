/**
 * Run from apps/web via tsx scripts/reconcile-platform-year.ts INPUT.json OUTPUT.json
 * See docs/finance/platform-reporting.md. No database, provider or network access.
 */
import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import {
  basename,
  dirname,
  join,
  relative,
  resolve,
  sep,
  isAbsolute,
} from 'node:path';
import { reconcilePlatformYear } from '../lib/services/tax/platform-reconciliation';

const root = realpathSync(resolve(__dirname, '../../..'));
function privateFile(file: string) {
  const path = join(realpathSync(dirname(resolve(file))), basename(file));
  const rel = relative(root, path);
  if (
    !path.endsWith('.json') ||
    !(isAbsolute(rel) || rel.startsWith('..' + sep))
  )
    throw new Error('Choose a private folder outside the repository');
  return path;
}
function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || process.argv.length !== 4)
    throw new Error('Expected input and output paths');
  const source = privateFile(input);
  const target = privateFile(output);
  if (!lstatSync(source).isFile()) throw new Error('Regular file required');
  const fd = openSync(source, 'r');
  let raw: unknown;
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 32 * 1024 * 1024)
      throw new Error('File unavailable or too large');
    raw = JSON.parse(readFileSync(fd, 'utf8').replace(/^\uFEFF/, ''));
  } finally {
    closeSync(fd);
  }
  const report = reconcilePlatformYear(raw);
  writeFileSync(target, JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  console.log(
    report.hasExceptions
      ? 'Review required. Exceptions recorded.'
      : 'Checks completed. Independent review required.'
  );
  if (report.hasExceptions) process.exitCode = 2;
}
try {
  main();
} catch {
  // File paths and parser errors can contain sensitive personal information.
  console.error(
    'Unable to reconcile. Check the private file paths, input schema and event references. Choose a new output path.'
  );
  process.exitCode = 1;
}
