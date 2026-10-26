#!/usr/bin/env node
/** Local calibration aid only: no network calls, approvals, splits or training exports. */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]
  );
const readRows = (path) =>
  readFileSync(path, 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map(JSON.parse);
const csvCell = (value) =>
  '"' +
  String(value ?? '')
    .replace(/^[=+@\-\t\r]/, (c) => "'" + c)
    .replace(/"/g, '""') +
  '"';

export function selectReviewRows(drafts, flagged, perKind = 25) {
  if (!Number.isInteger(perKind) || perKind < 1 || perKind > 100)
    throw Error('perKind must be 1–100');
  const selected = [],
    hashes = new Set(),
    names = new Set(),
    features = new Set();
  for (const [kind, input] of [
    ['draft', drafts],
    ['flagged', flagged],
  ]) {
    const pool = input
      .filter(
        (row) =>
          row.visibleObservation &&
          (kind !== 'draft' || row.localBoxCoordinates?.length)
      )
      .map((row) => ({ ...row, reviewPackKind: kind }))
      .sort((a, b) => a.id.localeCompare(b.id));
    let added = 0;
    while (added < perKind) {
      const candidates = pool.filter(
        (row) => !hashes.has(row.download?.sha256)
      );
      const rowFeatures = (row) => [
        ...(row.tags ?? []).filter((t) => t.startsWith('review-')),
        ...(row.localBoxCoordinates ?? []).map((b) => 'class:' + b.class),
      ];
      const score = (row) =>
        rowFeatures(row).filter((f) => !features.has(f)).length * 10 +
        (names.has(row.filename) ? 0 : 1);
      candidates.sort(
        (a, b) => score(b) - score(a) || a.id.localeCompare(b.id)
      );
      const row = candidates[0];
      if (!row) break;
      if (!/^[a-f0-9]{64}$/.test(row.download?.sha256 ?? ''))
        throw Error('Missing image hash: ' + row.id);
      selected.push(row);
      hashes.add(row.download.sha256);
      names.add(row.filename);
      rowFeatures(row).forEach((f) => features.add(f));
      added++;
    }
  }
  return selected;
}

export function buildReviewPack({ library, output, perKind = 25 }) {
  const root = realpathSync(library),
    dest = resolve(output);
  if (existsSync(dest))
    throw Error(
      'Output already exists; use a new directory to preserve review history'
    );
  const selected = selectReviewRows(
    readRows(resolve(root, 'ai-drafts/manifest.jsonl')),
    readRows(resolve(root, 'review-only/manifest.jsonl')),
    perKind
  );
  if (!selected.length) throw Error('No review candidates');
  const records = selected.map((row) => {
    if (!/^[a-zA-Z0-9]+$/.test(row.id)) throw Error('Invalid image ID');
    const source = realpathSync(resolve(root, row.download.path));
    const rel = relative(root, source);
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep))
      throw Error('Image outside library');
    if (digest(readFileSync(source)) !== row.download.sha256)
      throw Error('Image hash changed: ' + row.id);
    const boxes = row.localBoxCoordinates ?? [];
    if (
      !(row.width > 0 && row.height > 0) ||
      boxes.some(
        (b) =>
          ![b.xmin, b.ymin, b.xmax, b.ymax].every(Number.isFinite) ||
          b.xmin < 0 ||
          b.ymin < 0 ||
          b.xmax > row.width ||
          b.ymax > row.height ||
          b.xmax <= b.xmin ||
          b.ymax <= b.ymin
      )
    )
      throw Error('Invalid box geometry: ' + row.id);
    const proposalSha256 = digest(
      JSON.stringify({
        width: row.width,
        height: row.height,
        boxes,
        observation: row.visibleObservation,
        tags: row.tags,
      })
    );
    return {
      source,
      row,
      review: {
        imageId: row.id,
        imagePath: 'images/' + row.id + '.jpg',
        imageSha256: row.download.sha256,
        proposalSha256,
        reviewPackKind: row.reviewPackKind,
        proposedBoxes: boxes,
        visibleObservation: row.visibleObservation,
        flags: row.tags,
        editorUrl:
          'https://app.roboflow.com/hello-b0waw/' +
          encodeURIComponent(row.project) +
          '/annotate/image/' +
          row.id,
        decision: 'pending',
        reviewer: null,
        reviewedAt: null,
        permissionConfirmed: false,
        permissionEvidence: null,
        captureGroup: null,
        correctedVisibleFindings: null,
        notes: null,
        eligibleForTraining: false,
      },
    };
  });
  mkdirSync(resolve(dest, 'images'), { recursive: true });
  for (const { source, review } of records)
    copyFileSync(source, resolve(dest, review.imagePath));
  const reviews = records.map((x) => x.review);
  writeFileSync(
    resolve(dest, 'review-template.json'),
    JSON.stringify(
      {
        purpose: 'calibration-only; not accepted by the training audit',
        reviews,
      },
      null,
      2
    ) + '\n'
  );
  const columns = [
    'imageId',
    'imageSha256',
    'proposalSha256',
    'reviewPackKind',
    'decision',
    'reviewer',
    'reviewedAt',
    'permissionConfirmed',
    'permissionEvidence',
    'captureGroup',
    'correctedVisibleFindings',
    'notes',
    'editorUrl',
  ];
  writeFileSync(
    resolve(dest, 'review-register.csv'),
    [columns, ...reviews.map((row) => columns.map((key) => row[key]))]
      .map((row) => row.map(csvCell).join(','))
      .join('\n') + '\n'
  );
  const cards = records
    .map(({ row, review }, i) => {
      const boxes = review.proposedBoxes
        .map(
          (b) =>
            `<rect x="${b.xmin}" y="${b.ymin}" width="${b.xmax - b.xmin}" height="${b.ymax - b.ymin}"><title>${escapeHtml(b.class)}</title></rect>`
        )
        .join('');
      return `<article><h2>${i + 1}. ${escapeHtml(row.filename)}</h2><p>${escapeHtml(review.reviewPackKind)} · ${escapeHtml(row.id)}</p><div class="photo"><img loading="lazy" src="${review.imagePath}" alt="Review image ${i + 1}"><svg class="boxes" viewBox="0 0 ${row.width} ${row.height}" aria-label="Draft box overlay">${boxes}</svg></div><details><summary>Show AI proposal and uncertainty</summary><p>${escapeHtml(review.visibleObservation)}</p><p>Proposed labels: ${escapeHtml(review.proposedBoxes.map((b) => b.class).join(', ') || 'None — not a confirmed negative')}</p><ul>${review.flags
        .filter((t) => t.startsWith('review-'))
        .map((t) => '<li>' + escapeHtml(t) + '</li>')
        .join(
          ''
        )}</ul></details><p><a href="${escapeHtml(review.editorUrl)}" target="_blank" rel="noopener noreferrer">Open image in Roboflow</a></p></article>`;
    })
    .join('\n');
  writeFileSync(
    resolve(dest, 'index.html'),
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mintenance annotation review</title><style>body{font:16px/1.5 system-ui;margin:0;padding:24px;background:#f2f5f4;color:#172b27}header{max-width:900px}a{color:#00634c}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:20px;margin-top:24px}article{background:white;padding:18px;border:1px solid #cddbd5;border-radius:12px;min-width:0}h1{font-size:30px}h2{font-size:18px;overflow-wrap:anywhere}.photo{position:relative}.photo img{display:block;width:100%;height:auto}.boxes{position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none}.boxes rect{fill:none;stroke:#ff3d00;stroke-width:3;vector-effect:non-scaling-stroke}#overlay:checked~main .boxes{display:block}summary{cursor:pointer;margin-top:14px}li,p{overflow-wrap:anywhere}label{display:inline-block;padding:12px}small{display:block}</style><header><h1>Annotation calibration review</h1><p>${reviews.length} examples selected for label and uncertainty coverage. This is a discussion set, not a random sample or an accuracy benchmark.</p><p>Look at each original photo first. Record your own visible findings, then reveal the draft. Check every relevant region, including missed defects. Uncertainty is an acceptable outcome.</p><p><a href="review-register.csv" download>Download review register (CSV)</a> · <a href="review-template.json" download>Download detailed template (JSON)</a></p><p>Decisions: accept, correct, uncertain, reject, or confirmed_negative. Record reviewer/date, source permission evidence and capture group. Corrections belong in Roboflow; record a fresh export afterwards. These files never approve training automatically.</p></header><input id="overlay" type="checkbox"><label for="overlay">Show draft boxes on all images</label><small>Boxes and notes are AI proposals. Blank annotations do not mean healthy. No edits are saved by this page; use the downloaded register.</small><main>${cards}</main></html>`
  );
  const summary = {
    selected: reviews.length,
    draft: reviews.filter((x) => x.reviewPackKind === 'draft').length,
    flagged: reviews.filter((x) => x.reviewPackKind === 'flagged').length,
    uniqueImageHashes: new Set(reviews.map((x) => x.imageSha256)).size,
    trainingEligible: 0,
  };
  writeFileSync(
    resolve(dest, 'summary.json'),
    JSON.stringify(summary, null, 2) + '\n'
  );
  return summary;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { values } = parseArgs({
    options: {
      library: { type: 'string' },
      output: { type: 'string' },
      'per-kind': { type: 'string', default: '25' },
    },
  });
  if (!values.library || !values.output)
    throw Error(
      'Required: --library <candidate-library> --output <new-folder>'
    );
  console.log(
    JSON.stringify(
      buildReviewPack({
        library: values.library,
        output: values.output,
        perKind: Number(values['per-kind']),
      })
    )
  );
}
