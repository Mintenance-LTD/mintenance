import { CheckCircle2, Camera, Clock } from 'lucide-react';
import Link from 'next/link';

export function StartChecklist({
  funded,
  beforePhotoCount,
  windowPassed,
  canUpload = false,
}: {
  funded: boolean;
  beforePhotoCount: number;
  windowPassed: boolean;
  canUpload?: boolean;
}) {
  return (
    <section
      aria-label='Start checklist'
      className='space-y-3 rounded-xl border border-[#d6e4da] p-4'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h3 className='font-semibold'>Start checklist</h3>
        <span className='text-sm font-semibold text-[#17594b]'>
          {Number(funded) + Number(beforePhotoCount > 0)} of 2 ready
        </span>
      </div>
      <ul className='divide-y divide-[#dde9e1] text-sm'>
        <li className='flex items-center gap-3 py-3'>
          {funded ? (
            <CheckCircle2 size={19} className='text-[#14715a]' />
          ) : (
            <Clock size={19} />
          )}
          {funded
            ? 'Customer payment secured'
            : 'Waiting for homeowner payment'}
        </li>
        <li className='flex items-center gap-3 py-3'>
          {beforePhotoCount > 0 ? (
            <>
              <CheckCircle2 size={19} className='text-[#14715a]' />
              Before photos uploaded
            </>
          ) : (
            <>
              <Camera size={19} />
              {canUpload ? (
                <Link
                  href='#before-photos'
                  className='font-semibold text-[#17594b] underline'
                >
                  Upload at least one before photo on site
                </Link>
              ) : (
                <span>
                  Take before photos on site when the job is ready to start.
                </span>
              )}
            </>
          )}
        </li>
      </ul>
      {windowPassed && (
        <p className='text-sm leading-relaxed'>
          If the visit went ahead, you can still start once the checks pass. We
          record the actual start time. Otherwise agree a new date with the homeowner first.{' '}
          <Link href='#job-schedule' className='font-semibold underline'>
            View schedule
          </Link>
        </p>
      )}
    </section>
  );
}
