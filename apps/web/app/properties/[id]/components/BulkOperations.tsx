'use client';

import React, { useState } from 'react';
import { Layers, Plus, Download, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import Link from 'next/link';

interface Job {
  id: string;
  title: string;
  status: string;
  amount: number;
  date: string;
  category: string;
}

export default function BulkOperations({
  propertyId,
  jobs,
}: {
  propertyId: string;
  jobs: Job[];
}) {
  const [exporting, setExporting] = useState(false);

  const handleExportCompliance = async () => {
    setExporting(true);
    try {
      const completedJobs = jobs.filter((j) => j.status === 'completed');
      if (completedJobs.length === 0) {
        toast.error('No completed jobs to export');
        return;
      }

      const headers = [
        'Title',
        'Category',
        'Job budget (GBP)',
        'Date',
        'Status',
      ];
      const rows = completedJobs.map((j) => [
        `"${j.title.replace(/"/g, '""')}"`,
        j.category,
        j.amount.toFixed(2),
        // `date` is now a raw ISO timestamp — format for the CSV Date
        // column (previously it arrived pre-formatted as dd/mm/yyyy).
        new Date(j.date).toLocaleDateString('en-GB'),
        j.status,
      ]);

      const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join(
        '\n'
      );
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `property-${propertyId}-completed-job-history.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success('Job history downloaded');
    } catch {
      toast.error('Failed to export');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className='p-4 border border-gray-200 rounded-xl'>
      <div className='flex items-center gap-2 mb-3'>
        <Layers className='w-4 h-4 text-teal-600' />
        <h4 className='text-sm font-semibold text-gray-900'>Arrange work</h4>
      </div>
      <div className='space-y-2'>
        <Link
          href={`/jobs/create?property_id=${propertyId}`}
          className='pw-btn pw-btn-primary'
          style={{ width: '100%', padding: '20px 16px', marginBottom: 12 }}
        >
          <Plus className='w-3.5 h-3.5' />
          Post a job for this property
        </Link>

        <p className='pw-muted' style={{ marginBottom: 18, fontSize: 13 }}>
          Post a separate job for each property. Include at least one photo
          showing the work needed at that address.
        </p>

        <button
          type='button'
          onClick={handleExportCompliance}
          disabled={exporting}
          className='w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium hover:bg-gray-50 transition-colors flex items-center justify-center gap-2 disabled:opacity-50'
        >
          {exporting ? (
            <>
              <Loader2 className='w-3.5 h-3.5 animate-spin' /> Exporting...
            </>
          ) : (
            <>
              <Download className='w-3.5 h-3.5 text-gray-500' /> Export job
              history
            </>
          )}
        </button>
        <p className='pw-muted' style={{ marginTop: 10, fontSize: 13 }}>
          {jobs.filter((j) => j.status === 'completed').length} completed job
          {jobs.filter((j) => j.status === 'completed').length !== 1
            ? 's'
            : ''}{' '}
          available for export. Job history is not a compliance certificate.
        </p>
      </div>
    </div>
  );
}
