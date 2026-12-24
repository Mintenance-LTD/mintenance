'use client';
import { useEffect, useState } from 'react';

type Report = {
  kind: string;
  reason: string;
  text: string | null;
  rating: number | null;
  hasAttachment: boolean;
  decision: string | null;
  appeal: boolean;
  resolved: boolean;
};
export function SafetyReview({
  id,
  busy,
  reason,
  decide,
}: {
  id: string;
  busy: boolean;
  reason: string;
  decide: (action: string) => void;
}) {
  const [report, setReport] = useState<Report | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/admin/support/${id}/safety`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const { report } = await res.json();
        if (!controller.signal.aborted) setReport(report);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice(
            'Unable to open evidence. Verify assignment to an independent reviewer.'
          );
      });
    return () => controller.abort();
  }, [id]);
  if (!report) return <p role='status'>{notice}</p>;
  return (
    <fieldset className='my-3 space-y-2 rounded-lg border p-4'>
      <legend>
        {report.appeal
          ? 'Independent safety appeal'
          : 'Content safety decision'}
      </legend>
      <p>
        {report.kind} · {report.reason}
        {report.rating ? ' · ' + report.rating + ' stars' : ''}
      </p>
      <blockquote className='whitespace-pre-wrap break-words border-l-2 pl-3'>
        {report.text}
      </blockquote>
      {report.hasAttachment && (
        <p>Attachment retained. Escalate for restricted evidence review.</p>
      )}
      {report.decision && <p>Original decision · {report.decision}</p>}
      {!report.resolved && (
        <>
          <p>
            Record your reason in the notes above (at least 10 characters).
            Removal hides the item and preserves evidence. Notify the duty lead
            for immediate risks.
          </p>
          {(report.appeal
            ? [
                ['upheld', 'Uphold decision'],
                ['reversed', 'Reverse decision'],
              ]
            : [
                ['removed', 'Remove content'],
                ['retained', 'Keep content'],
              ]
          )
            .concat([['escalate', 'Escalate case']])
            .map(([action, label]) => (
              <button
                key={action}
                type='button'
                disabled={busy || reason.trim().length < 10}
                onClick={() => decide(action)}
              >
                {label}
              </button>
            ))}
        </>
      )}
    </fieldset>
  );
}
