import { FILE_LIMIT, IMPORT_LIMIT, type PropertyInput } from './agency-import';

export type SheetRow = { row: number; values: string[]; formula?: boolean };
const headers = new Map([
  ['property name', 'name'],
  ['name', 'name'],
  ['property reference', 'name'],
  ['address', 'address'],
  ['street address', 'address'],
  ['address line 1', 'address'],
  ['address line 2', 'second'],
  ['city', 'city'],
  ['town', 'city'],
  ['town city', 'city'],
  ['postcode', 'postcode'],
  ['post code', 'postcode'],
  ['property type', 'type'],
  ['type', 'type'],
]);
const problem =
  'Use the template headings. Address, City and Postcode are required.';

function parseCsv(data: Uint8Array): SheetRow[] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new Error('Save the spreadsheet as a UTF-8 CSV and try again.');
  }
  const header = text.split(/\r?\n/, 1)[0];
  const delimiter = header.includes('\t')
    ? '\t'
    : header.includes(';')
      ? ';'
      : ',';
  const records: SheetRow[] = [];
  let row = 1,
    line = 1,
    cell = '',
    quoted = false,
    closed = false;
  let values: string[] = [];
  const malformed = () =>
    new Error('Check the quotation marks near row ' + row + '.');
  for (let i = 0; i <= text.length; i++) {
    const c = i === text.length ? '\n' : text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (quoted) {
        quoted = false;
        closed = true;
      } else if (cell || closed) throw malformed();
      else quoted = true;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      line++;
      if (quoted) {
        cell += '\n';
        continue;
      }
      values.push(cell);
      if (values.some((value) => value.trim())) records.push({ row, values });
      if (records.length > IMPORT_LIMIT + 1)
        throw new Error(
          'Split the file into groups of up to ' + IMPORT_LIMIT + ' properties.'
        );
      row = line;
      cell = '';
      closed = false;
      values = [];
    } else if (c === delimiter && !quoted) {
      values.push(cell);
      if (values.length > 10) throw new Error(problem);
      cell = '';
      closed = false;
    } else if (closed) {
      if (!/\s/.test(c)) throw malformed();
    } else cell += c;
  }
  if (quoted) throw malformed();
  return records;
}

function readRows(records: SheetRow[]): PropertyInput[] {
  const [header, ...rows] = records;
  if (!header || header.formula) throw new Error(problem);
  const fields = header.values.map((value) =>
    headers.get(
      value
        .trim()
        .toLowerCase()
        .replace(/[\s_/-]+/g, ' ')
    )
  );
  if (
    fields.includes(undefined) ||
    new Set(fields).size !== fields.length ||
    !['address', 'city', 'postcode'].every((field) => fields.includes(field))
  )
    throw new Error(problem);
  if (!rows.length)
    throw new Error('Add at least one property below the headings.');
  if (rows.length > IMPORT_LIMIT)
    throw new Error('Import up to ' + IMPORT_LIMIT + ' properties at a time.');
  return rows.map(({ row, values, formula }) => {
    // A shifted row may contain unrelated cells in property columns.
    // Only send its row number and issue for review.
    if (values.length !== fields.length)
      return {
        row,
        issue: 'columns' as const,
        address: '',
        city: '',
        postcode: '',
        name: '',
        type: '',
      };
    const get = (field: string) => values[fields.indexOf(field)]?.trim() || '';
    const address = [get('address'), get('second')].filter(Boolean).join(', ');
    const issue = formula
      ? 'formula'
      : address.length > 500 || values.some((s) => s.length > 500)
        ? 'length'
        : undefined;
    return {
      row,
      issue,
      address: address.slice(0, 501),
      city: get('city').slice(0, 501),
      postcode: get('postcode').slice(0, 501),
      name: get('name').slice(0, 501),
      type: get('type').slice(0, 501),
    };
  });
}

export async function readImportFile(file: File): Promise<PropertyInput[]> {
  if (!file.size || file.size > FILE_LIMIT)
    throw new Error('Choose a non-empty file up to 1 MB.');
  if (!/\.(csv|xlsx)$/i.test(file.name))
    throw new Error('Choose a CSV or Excel .xlsx file.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length || bytes.length > FILE_LIMIT)
    throw new Error('Choose a non-empty file up to 1 MB.');
  if (/\.xlsx$/i.test(file.name)) {
    const { excelRows } = await import('./agency-import-excel');
    return readRows(excelRows(bytes));
  }
  return readRows(parseCsv(bytes));
}
