import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from '@testing-library/react';
import { beforeEach, afterEach, expect, vi, it } from 'vitest';
import { AgencyImport } from '@/app/agency/AgencyImport';
import {
  previewProperties,
  type PropertyInput,
} from '@/lib/properties/agency-import';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csrf-client', () => ({ fetchWithCsrf: api }));
const first =
  'Address,City,Postcode\n1 East Road,Manchester,M1 1AE\n2 East Road,Manchester,M1 1AE\n';
function file(contents = first) {
  const bytes = new TextEncoder().encode(contents);
  fireEvent.change(screen.getByLabelText('Choose property spreadsheet'), {
    target: {
      files: [
        {
          name: 'homes.csv',
          size: bytes.length,
          arrayBuffer: async () => bytes.buffer,
        },
      ],
    },
  });
}
function response(rows: PropertyInput[], orgId = 'a', failed = false) {
  return Response.json({
    orgId,
    workspace: 'Agency North',
    rows: rows.map((row, i) => ({
      ...row,
      status: failed && i === 1 ? 'failed' : 'imported',
      message: failed && i === 1 ? 'Check this row.' : 'Imported',
    })),
  });
}

beforeEach(() => {
  api.mockReset();
  api.mockImplementation(async (_url: string, options: RequestInit) => {
    const { orgId, rows, action } = JSON.parse(options.body as string);
    return action === 'preview'
      ? Response.json({
          orgId,
          rows: previewProperties(rows, [], Infinity),
          workspace: 'Agency North',
        })
      : response(rows, orgId);
  });
});
afterEach(cleanup);

it('previews the destination, issues and duplicates and imports only confirmed valid rows', async () => {
  const refresh = vi.fn();
  render(<AgencyImport orgId='a' onImported={refresh} />);
  const template = screen.getByRole('link', { name: 'Download CSV template' });
  expect(decodeURIComponent(template.getAttribute('href')!)).toContain(
    'Property name,Address,City,Postcode,Property type'
  );
  file(first + '1 East Road,Manchester,M1 1AE\n3 East Road,Manchester,invalid');
  await screen.findByText('Agency North');
  expect(screen.getByText('1 skipped')).toBeTruthy();
  expect(screen.getByText('1 to correct')).toBeTruthy();
  expect(screen.getByText('Check the UK postcode.')).toBeTruthy();
  expect(api).toHaveBeenCalledOnce();
  expect(api.mock.calls[0][0]).toBe('/api/portfolio/import');
  expect(JSON.parse(api.mock.calls[0][1].body).action).toBe('preview');
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Show issues only'));
  expect(screen.queryByText('2 East Road')).toBeNull();
  fireEvent.click(screen.getByText('Import 2 properties'));
  await screen.findByText('2 imported');
  const sent = JSON.parse(api.mock.calls[1][1].body);
  expect(sent).toMatchObject({ orgId: 'a', action: 'import' });
  expect(sent.rows.map((r: PropertyInput) => r.row)).toEqual([2, 3]);
  expect(sent.rows[0]).not.toHaveProperty('status');
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByText('Import 2 properties')).toBeNull();
});

it('preserves successes and retries only unconfirmed rows after a partial save', async () => {
  const refresh = vi.fn();
  render(<AgencyImport orgId='a' onImported={refresh} />);
  file();
  const confirm = await screen.findByText('Import 2 properties');
  api.mockImplementationOnce(async (_: string, options: RequestInit) =>
    response(JSON.parse(options.body as string).rows, 'a', true)
  );
  fireEvent.click(confirm);
  await screen.findByText('1 imported');
  expect(screen.getByText('1 unconfirmed')).toBeTruthy();
  fireEvent.click(screen.getByText('Retry unconfirmed rows'));
  await screen.findByText('2 imported');
  expect(JSON.parse(api.mock.calls[2][1].body).rows).toMatchObject([
    { row: 3 },
  ]);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('resets the review when switching workspaces', async () => {
  const view = render(<AgencyImport orgId='a' />);
  file();
  await screen.findByText('Import 2 properties');
  view.rerender(<AgencyImport orgId='b' />);
  expect(screen.queryByText('Import 2 properties')).toBeNull();
  expect(screen.queryByText('1 East Road')).toBeNull();
  expect(api).toHaveBeenCalledOnce();
});

it('treats a lost response as unconfirmed and never announces success', async () => {
  const refresh = vi.fn();
  render(<AgencyImport orgId='a' onImported={refresh} />);
  file();
  const confirm = await screen.findByText('Import 2 properties');
  api.mockRejectedValueOnce(new TypeError('network'));
  fireEvent.click(confirm);
  await screen.findByText('2 unconfirmed');
  expect(screen.getByRole('alert')).toHaveTextContent('interrupted');
  expect(refresh).not.toHaveBeenCalled();
});

it('rejects mismatched workspace responses and refuses an inaccessible import', async () => {
  render(<AgencyImport orgId='a' />);
  api.mockResolvedValueOnce(Response.json({ orgId: 'wrong', rows: [] }));
  file();
  expect(await screen.findByRole('alert')).toHaveTextContent('did not match');
  expect(screen.queryByText('Import 2 properties')).toBeNull();
  api.mockResolvedValueOnce(Response.json({}, { status: 403 }));
  file();
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('billing owner')
  );
  expect(screen.queryByText('Import 2 properties')).toBeNull();
});
