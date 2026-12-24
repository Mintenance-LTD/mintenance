#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

const ROUTES = [
  '/page',
  '/login/page',
  '/discover/page',
  '/contractor/(dashboard)/discover/page',
  '/jobs/create/page',
  '/messages/page',
  '/jobs/[id]/payment/page',
];
const LIMIT = 524288;
const read = (file) => fs.readFileSync(file, 'utf8');
// Next's FlightManifestPlugin merges the client modules of each ancestor
// segment, including its standalone page entry. /jobs/page and /jobs/[id]/page
// are separate navigations, not layouts of /jobs/[id]/payment/page. Retain any
// chunk referenced by the current page, shared layout, loading or error UI.
function routeChunks(clientModules, route) {
  const ancestors = new Set();
  const parts = route.split('/').slice(1, -1);
  for (let i = 0; i < parts.length; i++) {
    ancestors.add('/' + [...parts.slice(0, i), 'page'].join('/'));
  }
  let sawTarget = false;
  let sawOtherPage = false;
  const result = [];
  for (const { chunks } of Object.values(clientModules)) {
    if (!Array.isArray(chunks) || chunks.length % 2)
      throw Error('Invalid client manifest for ' + route);
    const group = chunks
      .filter((_, i) => i % 2 === 1)
      .map((asset) => decodeURIComponent(asset.split('?')[0]));
    const pages = group
      .map(
        (asset) =>
          /^static\/chunks\/app(\/(?:.*\/)?page)-[a-f0-9]+\.js$/.exec(
            asset
          )?.[1]
      )
      .filter(Boolean);
    if (pages.includes(route)) sawTarget = true;
    if (pages.length && pages.every((page) => ancestors.has(page))) {
      sawOtherPage = true;
      continue;
    }
    result.push(...group);
  }
  // /discover is a server-only role redirect. Its destination is measured too.
  if (sawOtherPage && !sawTarget && route !== '/discover/page')
    throw Error('Missing page entry for ' + route);
  return result;
}

function measure(
  build = path.resolve(__dirname, '../.next'),
  routes = ROUTES,
  limit = LIMIT
) {
  const base = JSON.parse(
    read(path.join(build, 'build-manifest.json'))
  ).rootMainFiles;
  if (!Array.isArray(base) || !base.some((file) => file.endsWith('.js')))
    throw Error('Missing App Router runtime');
  const sizes = new Map();
  const rows = routes.map((route) => {
    const source = read(
      path.join(build, 'server/app', route + '_client-reference-manifest.js')
    ).trim();
    // Parse only the emitted JSON assignment. Never execute the build output.
    const marker = 'globalThis.__RSC_MANIFEST[' + JSON.stringify(route) + ']=';
    if (!source.includes(marker))
      throw Error('Missing route manifest ' + route);
    const manifest = JSON.parse(
      source.slice(source.indexOf(marker) + marker.length).replace(/;$/, '')
    );
    const chunks = routeChunks(manifest.clientModules, route);
    if (!chunks.length) throw Error('No client chunks for ' + route);
    const assets = new Set([
      ...base.map((s) => decodeURIComponent(s.split('?')[0])),
      ...chunks,
    ]);
    let bytes = 0,
      gzip = 0;
    for (const file of assets) {
      if (
        !file.startsWith('static/chunks/') ||
        !file.endsWith('.js') ||
        file.includes('..') ||
        file.includes('\\')
      )
        throw Error('Unexpected JS asset ' + file);
      if (!sizes.has(file)) {
        const data = fs.readFileSync(path.join(build, file));
        if (!data.length) throw Error('Empty asset ' + file);
        sizes.set(file, { bytes: data.length, gzip: gzipSync(data).length });
      }
      bytes += sizes.get(file).bytes;
      gzip += sizes.get(file).gzip;
    }
    return {
      route,
      chunks: assets.size,
      bytes,
      gzip,
      pass: gzip > 0 && gzip <= limit,
    };
  });
  if (!rows.length) throw Error('No route budgets');
  return rows;
}
if (require.main === module) {
  const rows = measure();
  console.table(rows);
  console.log('Per-route gzip JS limit (bytes)', LIMIT);
  if (rows.some((row) => !row.pass)) process.exitCode = 1;
}
module.exports = { measure };
