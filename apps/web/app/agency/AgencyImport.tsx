'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  UploadCloud,
} from 'lucide-react';
import { fetchWithCsrf } from '@/lib/csrf-client';
import { readImportFile } from '@/lib/properties/agency-import-file';
import {
  IMPORT_COLUMNS,
  IMPORT_LIMIT,
  inputFields,
  issuesCsv,
  type ImportResponse,
  type ImportRow,
  type PropertyInput,
} from '@/lib/properties/agency-import';

type Props = { orgId: string; onImported?: () => void };
const statusStyle = {
  ready: 'bg-teal-50 text-teal-900',
  invalid: 'bg-amber-50 text-amber-900',
  duplicate: 'bg-slate-100 text-slate-700',
  failed: 'bg-rose-50 text-rose-900',
  imported: 'bg-emerald-50 text-emerald-900',
};
const statusLabel = {
  ready: 'Ready',
  invalid: 'Check',
  duplicate: 'Skipped',
  failed: 'Retry',
  imported: 'Added',
};
const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60';
const template =
  'data:text/csv;charset=utf-8,' +
  encodeURIComponent('\uFEFF' + IMPORT_COLUMNS.join(',') + '\r\n');

async function send(
  orgId: string,
  action: 'preview' | 'import',
  rows: PropertyInput[],
  signal: AbortSignal
) {
  const response = await fetchWithCsrf('/api/portfolio/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orgId, action, rows: rows.map(inputFields) }),
    signal,
  });
  if ([401, 402, 403].includes(response.status))
    throw new Error(
      'Sign in as the billing owner and check this workspace’s Agency plan.'
    );
  if (response.status === 429)
    throw new Error('Too many requests. Wait a minute before trying again.');
  if (!response.ok)
    throw new Error(
      'Couldn’t confirm the import. Check your connection and try again.'
    );
  const result: ImportResponse = await response.json();
  const valid =
    action === 'preview'
      ? ['ready', 'duplicate', 'invalid']
      : ['imported', 'duplicate', 'invalid', 'failed'];
  if (
    result.orgId !== orgId ||
    !Array.isArray(result.rows) ||
    rows.length !== result.rows.length ||
    result.rows.some(
      (row, i) => row.row !== rows[i].row || !valid.includes(row.status)
    )
  )
    throw new Error(
      'The response did not match this workspace and file. Check access and retry.'
    );
  return result;
}

function downloadIssues(rows: ImportRow[]) {
  const file = new Blob([issuesCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'Mintenance-property-issues.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// A workspace switch discards the entire review. An old response must not
// populate the new organisation's table or enable its import button.
export function AgencyImport({ orgId, onImported }: Props) {
  return <ImportPanel key={orgId} orgId={orgId} onImported={onImported} />;
}

function ImportPanel({ orgId, onImported }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [result, setResult] = useState<ImportResponse>();
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => controller.current?.abort(), []);
  const rows = result?.rows ?? [];
  const ready = rows.filter((row) => row.status === 'ready');
  const failed = rows.filter((row) => row.status === 'failed');
  const imported = rows.filter((row) => row.status === 'imported').length;
  const duplicates = rows.filter((row) => row.status === 'duplicate').length;
  const issues = rows.filter(
    (row) =>
      row.status === 'invalid' ||
      row.status === 'duplicate' ||
      row.status === 'failed'
  );
  const invalid = issues.length - duplicates - failed.length;

  async function review(file: File) {
    if (controller.current) return;
    const job = (controller.current = new AbortController());
    setBusy('Checking rows…');
    setError('');
    setIssuesOnly(false);
    setResult(undefined);
    setName(file.name);
    try {
      const parsed = await readImportFile(file);
      if (job.signal.aborted) return;
      const preview = await send(orgId, 'preview', parsed, job.signal);
      if (!job.signal.aborted) setResult(preview);
    } catch (reason) {
      if (!job.signal.aborted)
        setError(
          reason instanceof TypeError
            ? 'Couldn’t load the preview. Check the file and your connection, then choose the file again.'
            : reason instanceof Error
              ? reason.message
              : 'Choose a different file and try again.'
        );
    } finally {
      controller.current = null;
      if (!job.signal.aborted) setBusy('');
    }
  }

  async function commit() {
    const pending = failed.length ? failed : ready;
    if (!result || !pending.length || controller.current) return;
    const job = (controller.current = new AbortController());
    setBusy('Importing properties…');
    setError('');
    setIssuesOnly(false);
    let shouldRefresh = false;
    try {
      const saved = await send(orgId, 'import', pending, job.signal);
      if (job.signal.aborted) return;
      const updates = new Map(saved.rows.map((row) => [row.row, row]));
      setResult({
        ...result,
        rows: rows.map((row) => updates.get(row.row) ?? row),
      });
      shouldRefresh = saved.rows.some(
        (row) =>
          row.status === 'imported' ||
          (failed.length > 0 && row.status === 'duplicate')
      );
    } catch (reason) {
      if (!job.signal.aborted) {
        setError(
          reason instanceof Error && !(reason instanceof TypeError)
            ? reason.message
            : 'The connection was interrupted. Retry to check any unconfirmed rows.'
        );
        setResult({
          ...result,
          rows: rows.map((row) =>
            pending.includes(row)
              ? {
                  ...row,
                  status: 'failed',
                  message: 'Unconfirmed. Retry safely.',
                }
              : row
          ),
        });
      }
    } finally {
      controller.current = null;
      if (!job.signal.aborted) setBusy('');
    }
    if (shouldRefresh && !job.signal.aborted) onImported?.();
  }

  return (
    <section
      id='agency-import'
      aria-labelledby='agency-import-title'
      className='min-w-0 scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm sm:p-7'
    >
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex items-center gap-3'>
          <span className='rounded-xl bg-teal-50 p-3 text-teal-800'>
            <FileSpreadsheet size={22} aria-hidden />
          </span>
          <h2 id='agency-import-title' className='text-xl font-semibold'>
            Import properties
          </h2>
        </div>
        <a
          href={template}
          download='Mintenance-properties.csv'
          className={
            button + ' border border-slate-200 text-teal-800 hover:bg-teal-50'
          }
        >
          <Download size={16} aria-hidden /> Download CSV template
        </a>
      </div>
      <p className='mt-4 text-sm leading-6 text-slate-600'>
        Use one row per property. Include the flat number in{' '}
        <strong>Address</strong>, then add <strong>City</strong> and{' '}
        <strong>Postcode</strong>. Property name and type are optional. A blank
        type defaults to rental. To preserve an existing property’s history,{' '}
        <Link
          className='font-semibold text-teal-800 underline'
          href={
            '/portfolio?orgId=' + encodeURIComponent(orgId) + '&view=manage'
          }
        >
          link it to this workspace
        </Link>
        .
      </p>
      <input
        type='file'
        ref={input}
        hidden
        accept='.csv,.xlsx'
        aria-label='Choose property spreadsheet'
        disabled={!!busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void review(file);
        }}
      />
      {!result && !busy && (
        <>
          <button
            type='button'
            onClick={() => input.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const files = event.dataTransfer.files;
              if (files.length !== 1) {
                setError('Choose one file at a time.');
                return;
              }
              void review(files[0]);
            }}
            className={
              'mt-5 flex w-full flex-col items-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors hover:border-teal-600 hover:bg-teal-50 ' +
              (dragging
                ? 'border-teal-600 bg-teal-50'
                : 'border-slate-300 bg-slate-50')
            }
          >
            <UploadCloud size={26} className='mb-2 text-teal-700' aria-hidden />
            <span className='font-semibold text-teal-800'>
              Choose a file or drop it here
            </span>
            <span className='mt-1 text-sm text-slate-600'>
              CSV or single-sheet Excel (.xlsx) · up to {IMPORT_LIMIT}{' '}
              properties · 1 MB
            </span>
          </button>
          <p className='mt-3 text-xs leading-5 text-slate-600'>
            Use plain values and UK addresses. Leave out personal contact
            details, access codes and formulas. You’ll review the rows before
            anything is saved.
          </p>
        </>
      )}
      {busy && (
        <p
          role='status'
          className='mt-5 flex items-center gap-2 text-sm font-medium text-teal-800'
        >
          <Loader2 size={17} className='animate-spin' aria-hidden />
          {busy}
        </p>
      )}
      {error && (
        <p
          role='alert'
          className='mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-900'
        >
          {error}
        </p>
      )}
      {result && (
        <>
          <div className='mt-5 border-t border-slate-200 pt-5'>
            <p className='break-words font-semibold'>{result.workspace}</p>
            <p className='mt-1 break-all text-sm text-slate-500'>{name}</p>
            <p
              role='status'
              className='mt-3 flex flex-wrap items-center gap-2 text-sm font-medium'
            >
              {imported > 0 && (
                <CheckCircle2 size={17} className='text-teal-700' aria-hidden />
              )}
              {imported > 0 && <span>{imported} imported</span>}
              {!!ready.length && <span>{ready.length} ready</span>}
              {!!duplicates && <span>{duplicates} skipped</span>}
              {!!invalid && <span>{invalid} to correct</span>}
              {!!failed.length && <span>{failed.length} unconfirmed</span>}
            </p>
            <p className='mt-2 text-sm leading-6 text-slate-600'>
              Existing properties stay unchanged. We skip matches on street
              address and postcode in this workspace.
              {invalid > 0 &&
                ' Correct flagged rows in your original spreadsheet and upload it again.'}
              {failed.length > 0 &&
                ' Retrying checks for properties already saved.'}
            </p>
          </div>
          {issues.length > 0 && (
            <div className='mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-teal-800'>
              <label className='flex min-h-10 items-center gap-2'>
                <input
                  type='checkbox'
                  checked={issuesOnly}
                  onChange={(e) => setIssuesOnly(e.target.checked)}
                />
                Show issues only
              </label>
              <button
                type='button'
                className='flex min-h-10 items-center gap-2 font-semibold underline'
                onClick={() => downloadIssues(rows)}
              >
                <Download size={15} aria-hidden /> Download issues
              </button>
            </div>
          )}
          <div
            className='mt-4 max-h-96 overflow-auto rounded-xl border border-slate-200'
            tabIndex={0}
            role='region'
            aria-label='Property import review'
          >
            <table className='w-full text-left text-sm'>
              <thead className='sticky top-0 bg-slate-100 text-slate-700'>
                <tr>
                  {['Row', 'Property', 'Address', 'Type', 'Result'].map((h) => (
                    <th key={h} scope='col' className='px-3 py-3 font-semibold'>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className='divide-y divide-slate-100'>
                {(issuesOnly ? issues : rows).map((row) => (
                  <tr key={row.row} className='align-top'>
                    <th
                      scope='row'
                      className='px-3 py-3 font-medium text-slate-500'
                    >
                      {row.row}
                    </th>
                    <td className='min-w-28 max-w-52 break-words px-3 py-3 font-medium'>
                      {row.name || '—'}
                    </td>
                    <td className='min-w-44 max-w-72 break-words px-3 py-3'>
                      {row.address || '—'}
                      <div className='text-slate-500'>
                        {row.city} {row.postcode}
                      </div>
                    </td>
                    <td className='max-w-32 break-words px-3 py-3 capitalize'>
                      {row.type || '—'}
                    </td>
                    <td className='min-w-40 px-3 py-3'>
                      <span
                        className={
                          'inline-block rounded-full px-2 py-1 text-xs font-semibold ' +
                          statusStyle[row.status]
                        }
                      >
                        {statusLabel[row.status]}
                      </span>
                      {row.status !== 'ready' && row.status !== 'imported' && (
                        <p className='mt-1 text-xs leading-5 text-slate-600'>
                          {row.message}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className='mt-5 flex flex-wrap items-center gap-3'>
            {(ready.length > 0 || failed.length > 0) && (
              <button
                type='button'
                disabled={!!busy}
                className={button + ' bg-teal-800 text-white hover:bg-teal-900'}
                onClick={() => void commit()}
              >
                {failed.length
                  ? 'Retry unconfirmed rows'
                  : 'Import ' +
                    ready.length +
                    (ready.length === 1 ? ' property' : ' properties')}
              </button>
            )}
            <button
              type='button'
              disabled={!!busy}
              className={button + ' border border-slate-200 text-teal-800'}
              onClick={() => input.current?.click()}
            >
              Choose another file
            </button>
            <button
              type='button'
              disabled={!!busy}
              className={button + ' text-slate-600'}
              onClick={() => {
                setResult(undefined);
                setError('');
                setName('');
              }}
            >
              Clear preview
            </button>
          </div>
        </>
      )}
    </section>
  );
}
