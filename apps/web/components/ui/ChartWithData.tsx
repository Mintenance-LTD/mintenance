'use client';

import { useEffect, useRef, type ReactNode } from 'react';

// The chart library's SVG and generated legends do not expose reliable labels.
// Give the same data a keyboard-accessible, readable representation.
export function ChartWithData({
  title,
  headers,
  rows,
  children,
}: {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  children: ReactNode;
}) {
  const visual = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = visual.current;
    if (!chart) return;
    // Tremor adds tab stops to static legends and pie slices after mounting
    // and on resize. Keep pointer tooltips and route keyboard users to the table.
    const sync = () => {
      for (const node of chart.querySelectorAll('[tabindex="0"]')) {
        node.setAttribute('tabindex', '-1');
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(chart, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['tabindex'],
    });
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={visual} aria-hidden='true'>
        {children}
      </div>
      <details className='mt-3 text-sm text-slate-800'>
        <summary className='cursor-pointer py-3 font-semibold text-teal-800'>
          View figures <span className='sr-only'>for {title}</span>
        </summary>
        <div
          className='overflow-x-auto'
          role='region'
          tabIndex={0}
          aria-label={title}
        >
          <table className='w-full text-right'>
            <caption className='sr-only'>{title}</caption>
            <thead>
              <tr>
                {headers.map((label) => (
                  <th
                    key={label}
                    scope='col'
                    className='px-2 py-2 first:text-left'
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, ...values], i) => (
                <tr key={i} className='border-t border-slate-200'>
                  <th scope='row' className='px-2 py-2 text-left'>
                    {label}
                  </th>
                  {values.map((value, j) => (
                    <td key={j} className='px-2 py-2 tabular-nums'>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
