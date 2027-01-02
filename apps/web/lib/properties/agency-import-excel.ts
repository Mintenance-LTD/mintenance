import { unzipSync } from 'fflate';
import { FILE_LIMIT, IMPORT_LIMIT } from './agency-import';
import type { SheetRow } from './agency-import-file';

// Read a small, single-sheet values table in the browser. No external
// relationships, formula evaluation, styles or macros are needed.
const unsupported =
  'Use one visible worksheet with plain values, or save it as a UTF-8 CSV.';
const sheetFile = /^xl\/worksheets\/sheet\d+\.xml$/;
const elements = (node: Document | Element, local: string) =>
  Array.from(node.getElementsByTagName('*')).filter(
    (el) => el.localName === local
  );
const text = (node: Element) =>
  elements(node, 't')
    .map((t) => t.textContent ?? '')
    .join('');

function workbookParts(data: Uint8Array) {
  const seen = new Set<string>();
  let total = 0;
  if (data.length < 22 || data.length > FILE_LIMIT)
    throw new Error(unsupported);
  const files = unzipSync(data, {
    filter({ name, size, originalSize, compression }) {
      if (
        seen.has(name) ||
        seen.size >= 128 ||
        /(?:\.bin$|externalLinks\/)/i.test(name)
      )
        throw new Error(unsupported);
      seen.add(name);
      if (
        name !== 'xl/workbook.xml' &&
        name !== 'xl/sharedStrings.xml' &&
        !sheetFile.test(name)
      )
        return false;
      total += originalSize;
      if (
        total > 2 * FILE_LIMIT ||
        !Number.isSafeInteger(originalSize) ||
        originalSize < 0 ||
        size > FILE_LIMIT ||
        (compression === 0 && size !== originalSize)
      )
        throw new Error(unsupported);
      return true;
    },
  });
  const sheets = Object.keys(files).filter((name) => sheetFile.test(name));
  if (sheets.length !== 1 || !files['xl/workbook.xml'])
    throw new Error(unsupported);
  function xml(part: string) {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(
      files[part]
    );
    if (
      /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source) ||
      source.split('<', 30001).length > 30000
    )
      throw new Error(unsupported);
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (elements(doc, 'parsererror').length) throw new Error(unsupported);
    return doc;
  }
  const sheet = elements(xml('xl/workbook.xml'), 'sheet');
  if (
    sheet.length !== 1 ||
    (sheet[0].getAttribute('state') || 'visible') !== 'visible'
  )
    throw new Error(unsupported);
  return {
    shared: files['xl/sharedStrings.xml']
      ? elements(xml('xl/sharedStrings.xml'), 'si').map(text)
      : [],
    worksheet: xml(sheets[0]),
  };
}

export function excelRows(data: Uint8Array): SheetRow[] {
  try {
    const { shared, worksheet } = workbookParts(data);
    // A small compressed file can reference the same large string repeatedly.
    // Bound the expanded cell data too, before constructing preview rows.
    if (
      shared.some((value) => value.length > 4096) ||
      elements(worksheet, 'mergeCell').length ||
      elements(worksheet, 'col').some((col) =>
        ['1', 'true'].includes(col.getAttribute('hidden') || '')
      )
    )
      throw new Error(unsupported);
    const result: SheetRow[] = [];
    let previous = 0;
    let expanded = 0;
    for (const record of elements(worksheet, 'row')) {
      const row = Number(record.getAttribute('r'));
      if (
        !Number.isInteger(row) ||
        row <= previous ||
        row > 1048576 ||
        ['1', 'true'].includes(record.getAttribute('hidden') || '')
      )
        throw new Error(unsupported);
      previous = row;
      const values: string[] = [];
      let formula = false;
      for (const cell of elements(record, 'c')) {
        const type = cell.getAttribute('t') || 'n';
        const raw = elements(cell, 'v')[0]?.textContent || '';
        const bad =
          elements(cell, 'f').length > 0 ||
          !['s', 'inlineStr', 'str', 'n'].includes(type);
        const value = bad
          ? ''
          : type === 'inlineStr'
            ? text(cell)
            : type === 's'
              ? /^\d+$/.test(raw)
                ? shared[Number(raw)]
                : undefined
              : raw;
        if (value === undefined) throw new Error(unsupported);
        expanded += value.length;
        if (expanded > FILE_LIMIT) throw new Error(unsupported);
        if (!value && !bad) continue;
        const ref = /^([A-J])([0-9]+)$/.exec(cell.getAttribute('r') || '');
        if (!ref || Number(ref[2]) !== row) throw new Error(unsupported);
        const index = ref[1].charCodeAt(0) - 65;
        if (values[index] !== undefined) throw new Error(unsupported);
        if (bad) formula = true;
        values[index] = value;
      }
      if (!values.length) continue;
      const count = Math.max(values.length, result[0]?.values.length ?? 0);
      result.push({
        row,
        formula,
        values: Array.from({ length: count }, (_, i) => values[i] || ''),
      });
      if (result.length > IMPORT_LIMIT + 1) throw new Error(unsupported);
    }
    return result;
  } catch {
    throw new Error(unsupported);
  }
}
