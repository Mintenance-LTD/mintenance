import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildReviewPack,
  selectReviewRows,
} from './build-annotation-review-pack.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'mint-review-pack-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bytes = Buffer.from('synthetic-test-image-bytes');
  const hash = createHash('sha256').update(bytes).digest('hex');
  mkdirSync(join(root, 'ai-drafts/images'), { recursive: true });
  mkdirSync(join(root, 'review-only'), { recursive: true });
  writeFileSync(join(root, 'ai-drafts/images/abc.jpg'), bytes);
  const row = {
    id: 'abc',
    filename: '=unsafe<script>.jpg',
    project: 'example',
    width: 640,
    height: 640,
    download: { path: 'ai-drafts/images/abc.jpg', sha256: hash },
    tags: ['review-material-class'],
    localBoxCoordinates: [
      { class: '<crack>', xmin: 1, ymin: 2, xmax: 30, ymax: 40 },
    ],
    visibleObservation: '<script>alert(1)</script>',
  };
  const save = () => {
    writeFileSync(
      join(root, 'ai-drafts/manifest.jsonl'),
      JSON.stringify(row) + '\n'
    );
    writeFileSync(join(root, 'review-only/manifest.jsonl'), '');
  };
  save();
  return { root, row, save };
}

test('selection is deterministic and excludes duplicate bytes across both groups', () => {
  const row = (id, hash, flags) => ({
    id,
    filename: id,
    visibleObservation: 'visible',
    download: { sha256: hash.repeat(64) },
    localBoxCoordinates: [{ class: 'crack' }],
    tags: flags,
  });
  const a = row('a', 'a', ['review-a']),
    b = row('b', 'b', ['review-b']);
  const duplicate = { ...a, id: 'c' };
  assert.deepEqual(
    selectReviewRows([b, a], [duplicate], 2).map((x) => x.id),
    ['a', 'b']
  );
  assert.deepEqual(
    selectReviewRows([a, b], [duplicate], 2).map((x) => x.id),
    ['a', 'b']
  );
});

test('pack preserves pending status and hashes; escapes untrusted text and refuses overwrite', (t) => {
  const { root, row } = fixture(t),
    output = join(root, 'pack');
  const summary = buildReviewPack({ library: root, output, perKind: 1 });
  assert.equal(summary.trainingEligible, 0);
  const review = JSON.parse(
    readFileSync(join(output, 'review-template.json'), 'utf8')
  ).reviews[0];
  assert.equal(review.imageSha256, row.download.sha256);
  assert.equal(review.decision, 'pending');
  assert.equal(review.reviewer, null);
  assert.equal(review.permissionConfirmed, false);
  assert.equal(review.eligibleForTraining, false);
  assert.match(review.proposalSha256, /^[a-f0-9]{64}$/);
  const html = readFileSync(join(output, 'index.html'), 'utf8');
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;alert'));
  assert.throws(
    () => buildReviewPack({ library: root, output, perKind: 1 }),
    /already exists/
  );
});

test('changed bytes and invalid coordinates fail before output creation', (t) => {
  const { root, row, save } = fixture(t),
    output = join(root, 'pack');
  writeFileSync(join(root, row.download.path), 'changed');
  assert.throws(
    () => buildReviewPack({ library: root, output, perKind: 1 }),
    /hash changed/
  );
  assert.equal(existsSync(output), false);
  row.download.sha256 = createHash('sha256').update('changed').digest('hex');
  row.localBoxCoordinates[0].xmax = 700;
  save();
  assert.throws(
    () => buildReviewPack({ library: root, output, perKind: 1 }),
    /Invalid box/
  );
  assert.equal(existsSync(output), false);
});

test('images outside the chosen library are refused', (t) => {
  const { root, row, save } = fixture(t);
  const library = join(root, 'nested');
  mkdirSync(library);
  mkdirSync(join(library, 'ai-drafts'));
  mkdirSync(join(library, 'review-only'));
  row.download.path = '../ai-drafts/images/abc.jpg';
  save();
  writeFileSync(join(library, 'ai-drafts/manifest.jsonl'), JSON.stringify(row));
  writeFileSync(join(library, 'review-only/manifest.jsonl'), '');
  assert.throws(
    () => buildReviewPack({ library, output: join(root, 'pack'), perKind: 1 }),
    /outside library/
  );
});
