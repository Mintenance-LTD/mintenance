import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { checkFile, collectRoutes } from './check-internal-links';

test('download handlers accept navigation while POST-only endpoints do not', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'link-handlers-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [name, method] of [['terms/download-trial', 'GET'], ['submit', 'POST']]) {
    const sub = path.join(dir, name);
    await mkdir(sub, { recursive: true });
    await writeFile(path.join(sub, 'route.ts'), 'export function ' + method + '() {}');
  }
  assert.deepEqual(await collectRoutes(dir), ['/terms/download-trial']);
});

test('dynamic prefixes are not complete URLs, while broken literals still fail', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'link-check-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'links.tsx');
  await writeFile(file, `
    <Link href={'/building-assessments/' + selected.id}>Open</Link>
    router.push('/jobs/' + id);
    <Link href="/does-not-exist">Broken</Link>
    <Link href="/jobs">Jobs</Link>
  `);
  const findings = await checkFile(file, ['/jobs', '/jobs/[id]', '/building-assessments/[id]']);
  assert.deepEqual(findings.map(f => f.url), ['/does-not-exist']);
});
