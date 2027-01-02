import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readImportFile } from '@/lib/properties/agency-import-file';
import {
  FILE_LIMIT,
  issuesCsv,
  previewProperties,
} from '@/lib/properties/agency-import';

const upload = (name: string, bytes: Uint8Array) =>
  readImportFile({
    name,
    size: bytes.length,
    arrayBuffer: async () => bytes.slice().buffer,
  } as File);
const csv = (data: string) => upload('portfolio.csv', strToU8(data));
const first = 'Property name,Address,City,Postcode,Property type\r\n';
const headings =
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>';
function xlsx(extra: Record<string, string> = {}) {
  const sheets = {
    'xl/workbook.xml':
      '<workbook><sheets><sheet name="Homes"/></sheets></workbook>',
    'xl/sharedStrings.xml':
      '<sst><si><t>Address</t></si><si><t>City</t></si><si><t>Postcode</t></si></sst>',
    'xl/worksheets/sheet1.xml':
      '<worksheet><sheetData>' +
      headings +
      '<row r="3"><c r="A3" t="inlineStr"><is><t>1 East Road</t></is></c><c r="B3" t="inlineStr"><is><t>Manchester</t></is></c><c r="C3" t="inlineStr"><is><t>M1 1AE</t></is></c></row>' +
      '<row r="4"><c r="A4"><f>2+2</f><v>4</v></c></row></sheetData></worksheet>',
    ...extra,
  };
  return upload(
    'portfolio.XLSX',
    zipSync(
      Object.fromEntries(
        Object.entries(sheets).map(([k, v]) => [k, strToU8(v)])
      )
    )
  );
}

describe('agency import files', () => {
  it('handles a BOM, Excel quoting, embedded commas, blank lines, mixed case and duplicate flats', async () => {
    const rows = await csv(
      '\uFEFF' +
        first +
        '"A ""West""","Flat 2, 10 Birch Road",Manchester,m11ae,rental\r\n\r\n' +
        'Other,flat 2 10 BIRCH ROAD,Manchester,M1 1AE,\r\n' +
        ',Flat 3 10 Birch Road,Manchester,M1 1AE,Flat\r\n'
    );
    const result = previewProperties(rows, [], 3);
    expect(result[0]).toMatchObject({
      name: 'A "West"',
      postcode: 'M1 1AE',
      row: 2,
      status: 'ready',
    });
    expect(result[1]).toMatchObject({
      row: 4,
      status: 'duplicate',
      message: 'Same address as row 2.',
    });
    expect(result[2]).toMatchObject({
      name: 'Flat 3 10 Birch Road',
      type: 'residential',
      status: 'ready',
    });
  });
  it('supports optional fields, alternate ordering, and existing full addresses without exposing IDs', async () => {
    const rows = await csv(
      'Town;Post code;Address line 1;Address line 2\nManchester;M1 1AE;Flat 1;2 Bridge Street'
    );
    expect(previewProperties(rows, [], 1)[0]).toMatchObject({
      address: 'Flat 1, 2 Bridge Street',
      type: 'rental',
    });
    expect(
      previewProperties(
        rows,
        [
          {
            address: 'Flat 1, 2 Bridge Street, Manchester, M1 1AE',
            city: 'Manchester',
            postcode: null,
          },
        ],
        1
      )[0].status
    ).toBe('duplicate');
  });
  it('validates each row independently and neutralises formulas in the issues download', async () => {
    const list = previewProperties(
      await csv(
        first +
          '=2+2,1 Road,London,SW1A 1AA,rental\n' +
          ',1 Road,London,BAD,rental\n' +
          ',1 Road,London,SW1A 1AA,unknown\n' +
          ',1 Road,London,SW1A 1AA\n' +
          ',1 Road,London,SW1A 1AA,rental'
      ),
      [],
      1
    );
    expect(list.map((r) => r.status)).toEqual([
      'invalid',
      'invalid',
      'invalid',
      'invalid',
      'ready',
    ]);
    expect(issuesCsv(list)).toContain('"\'=2+2"');
    expect(issuesCsv(list)).not.toContain('Ready to import');
  });
  it.each([
    [
      'Address,City,Postcode,Email\n1 Road,London,W1A 1AA,a@example.test',
      /template/,
    ],
    [first + '"open,1 Road,London,SW1A 1AA,rental', /quotation/],
    [first, /at least one/],
    [first + ',1 Road,London,SW1A 1AA,rental\n'.repeat(251), /250/],
  ] as const)(
    'rejects unsafe or malformed CSV input %#',
    async (contents, message) => {
      await expect(csv(contents)).rejects.toThrow(message);
    }
  );
  it('reads an Excel sheet with shared strings and sparse rows, ignoring cached formula results', async () => {
    const results = previewProperties(await xlsx(), [], 5);
    expect(results[0]).toMatchObject({
      row: 3,
      address: '1 East Road',
      city: 'Manchester',
      postcode: 'M1 1AE',
      status: 'ready',
    });
    expect(results[1]).toMatchObject({
      row: 4,
      status: 'invalid',
      issue: 'formula',
    });
    expect(results[1].address).toBe('');
  });
  it.each([
    { 'xl/worksheets/sheet2.xml': '<worksheet/>' },
    { 'xl/workbook.xml': '<!DOCTYPE workbook><workbook><sheet/></workbook>' },
    { 'xl/vbaProject.bin': 'macro' },
    {
      'xl/worksheets/sheet1.xml':
        '<worksheet><cols><col hidden="1" min="1" max="1"/></cols></worksheet>',
    },
    { 'xl/sharedStrings.xml': 'x'.repeat(2 * FILE_LIMIT + 1) },
  ])('rejects unsupported, active or oversized workbooks %#', async (extra) => {
    await expect(xlsx(extra)).rejects.toThrow('one visible worksheet');
  });
  it('does not pass through unexpected or shifted spreadsheet columns', async () => {
    const rows = await csv(
      'Address,City,Postcode\nPrivate contact,Flat 1,London,W1A 1AA'
    );
    expect(rows[0].issue).toBe('columns');
    expect(JSON.stringify(rows)).not.toContain('Private contact');
  });
  it('recognises a legacy address with the town and country embedded in a single field', async () => {
    const rows = await csv(
      'Address,City,Postcode\nFlat 1 Main Road,London,W1A 1AA'
    );
    const existing = [
      {
        address: 'Flat 1 Main Road, London, W1A 1AA, United Kingdom',
        city: null,
        postcode: null,
      },
    ];
    expect(previewProperties(rows, existing, 1)[0].status).toBe('duplicate');
  });
  it('refuses oversized files and legacy binary spreadsheets', async () => {
    await expect(
      upload('bad.xlsx', new Uint8Array(FILE_LIMIT + 1))
    ).rejects.toThrow('1 MB');
    await expect(upload('old.xls', new Uint8Array(4))).rejects.toThrow('.xlsx');
  });
});
