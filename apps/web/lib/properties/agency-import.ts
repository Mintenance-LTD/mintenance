import { normalisePropertyType } from './property-type';

export const IMPORT_LIMIT = 250;
export const FILE_LIMIT = 1024 * 1024;
export const IMPORT_COLUMNS = [
  'Property name',
  'Address',
  'City',
  'Postcode',
  'Property type',
];
export type PropertyInput = {
  row: number;
  name: string;
  address: string;
  city: string;
  postcode: string;
  type: string;
  issue?: 'columns' | 'formula' | 'length';
};
export type ImportStatus =
  'ready' | 'invalid' | 'duplicate' | 'imported' | 'failed';
export type ImportRow = PropertyInput & {
  status: ImportStatus;
  message: string;
};
export type ImportResponse = {
  orgId: string;
  workspace: string;
  rows: ImportRow[];
};
type Address = {
  address: string;
  city: string | null;
  postcode: string | null;
};

const postcodePattern =
  /^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[ABD-HJLNP-UW-Z]{2})$/;
const clean = (value: string) =>
  value.normalize('NFKC').trim().replace(/\s+/g, ' ');
const cleanStreet = (s: string) =>
  clean(s).toLowerCase().replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
const postcodeKey = (value: string) =>
  clean(value).toUpperCase().replace(/\s/g, '');
const unsafe = (value: string) =>
  /^[=+\-@]|[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);

// Some older records have the city and postcode inside the street address.
// Keep unit numbers and ranges intact, even when several flats share a postcode.
export function addressKey(record: Address) {
  let street = cleanStreet(record.address).replace(
    / (?:united kingdom|uk)$/,
    ''
  );
  const suffix = street.match(
    /\b(gir\s?0aa|[a-z]{1,2}\d[a-z\d]?\s?\d[a-z]{2})$/i
  );
  const postcode = postcodeKey(record.postcode || suffix?.[1] || '');
  if (suffix && postcode === postcodeKey(suffix[1]))
    street = street.slice(0, suffix.index).trim();
  const city = cleanStreet(record.city || '');
  if (city && street.endsWith(' ' + city))
    street = street.slice(0, -city.length).trim();
  return postcode + '|' + street;
}

function checkRow(input: PropertyInput): ImportRow {
  const address = clean(input.address);
  const code = postcodeKey(input.postcode);
  const city = clean(input.city);
  const name = clean(input.name) || address;
  const type = normalisePropertyType(clean(input.type) || 'rental');
  const invalid = (message: string): ImportRow => ({
    ...input,
    status: 'invalid',
    message,
  });
  if (input.issue === 'columns')
    return invalid('Match the number of columns to the header.');
  if (input.issue === 'formula')
    return invalid('Replace formulas or cell errors with plain values.');
  if (input.issue === 'length')
    return invalid('Shorten the long cell in this row.');
  if (
    [name, address, city, clean(input.postcode), clean(input.type)].some(unsafe)
  )
    return invalid('Use plain text without formulas or markup.');
  if (address.length < 3 || address.length > 500 || !/\p{L}/u.test(address))
    return invalid('Enter a street address of 3 to 500 characters.');
  if (name.length > 255)
    return invalid('Give this property a name of up to 255 characters.');
  if (city.length < 2 || city.length > 100 || !/\p{L}/u.test(city))
    return invalid('Enter a town or city of 2 to 100 characters.');
  if (!postcodePattern.test(code)) return invalid('Check the UK postcode.');
  if (!type) return invalid('Use rental, residential or commercial.');
  const postcode = code.slice(0, -3) + ' ' + code.slice(-3);
  const row = { row: input.row, name, address, city, postcode, type };
  if (!addressKey(row).split('|')[1])
    return invalid('Enter the street as well as the postcode.');
  return { ...row, status: 'ready', message: 'Ready to import' };
}

export function previewProperties(
  rows: PropertyInput[],
  existing: Address[],
  capacity: number
): ImportRow[] {
  const known = new Set(existing.map(addressKey));
  const seen = new Map<string, number>();
  return rows.map((input) => {
    const row = checkRow(input);
    if (row.status !== 'ready') return row;
    const key = addressKey(row);
    // Some mobile records contain both the street and town in the address,
    // but no separate city value.
    const withTown = key + ' ' + cleanStreet(row.city);
    if (known.has(key) || known.has(withTown))
      return {
        ...row,
        status: 'duplicate',
        message: 'Already in this workspace.',
      };
    const first = seen.get(key);
    if (first)
      return {
        ...row,
        status: 'duplicate',
        message: 'Same address as row ' + first + '.',
      };
    seen.set(key, row.row);
    if (capacity <= 0)
      return { ...row, status: 'invalid', message: 'Property limit reached.' };
    capacity -= 1;
    return row;
  });
}

// Never pass status flags, arbitrary columns or ownership fields to the API.
export function inputFields({
  row,
  name,
  address,
  city,
  postcode,
  type,
  issue,
}: PropertyInput): PropertyInput {
  return { row, name, address, city, postcode, type, issue };
}

export function issuesCsv(rows: ImportRow[]): string {
  const cell = (value: string) => {
    const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(value.normalize('NFKC'))
      ? "'" + value
      : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return (
    '\uFEFF' +
    [
      ['Row', ...IMPORT_COLUMNS, 'Issue'],
      ...rows
        .filter(
          (r) =>
            r.status === 'invalid' ||
            r.status === 'failed' ||
            r.status === 'duplicate'
        )
        .map((r) => [
          String(r.row),
          r.name,
          r.address,
          r.city,
          r.postcode,
          r.type,
          r.message,
        ]),
    ]
      .map((row) => row.map(cell).join(','))
      .join('\r\n')
  );
}
