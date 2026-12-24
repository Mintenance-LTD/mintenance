'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');
const paths = execFileSync(
  'git',
  [
    'ls-files',
    '-co',
    '--exclude-standard',
    '-z',
    '--',
    'apps/web',
    'apps/mobile',
    'packages',
    'scripts',
  ],
  {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  }
)
  .split('\0')
  .filter(
    (file) =>
      /\.[cm]?[jt]sx?$/.test(file) && fs.existsSync(path.join(root, file))
  );
for (const app of ['web', 'mobile']) {
  const tests = paths.filter(
    (file) =>
      file.startsWith('apps/' + app + '/') && /\.(test|spec)\.tsx?$/.test(file)
  );
  if (!tests.length) throw Error('No test sources found for ' + app);
  console.log(app, tests.length, 'test sources');
}
let problems = 0;
for (const file of paths) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(path.join(root, file), 'utf8'),
    ts.ScriptTarget.Latest,
    false
  );
  for (const d of source.parseDiagnostics) {
    if (++problems > 25) break;
    const pos = source.getLineAndCharacterOfPosition(d.start || 0);
    console.error(
      file + ':' + (pos.line + 1) + ':' + (pos.character + 1),
      ts.flattenDiagnosticMessageText(d.messageText, ' ')
    );
  }
}
console.log(paths.length, 'source files checked');
if (problems > 0) process.exitCode = 1;
