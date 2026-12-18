'use client';

import React from 'react';
import Image from 'next/image';
import { Building2, ArrowRight } from 'lucide-react';
import type { StatusConfig } from './contractHelpers';
import { formatCurrency } from './contractHelpers';
import type { Contract } from './useContractData';

interface ContractCompactCardProps {
  contract: Contract;
  logoUrl: string | null | undefined;
  statusConfig: StatusConfig;
  canSign: boolean | null | undefined;
  isDraft: boolean;
  onOpenDetail: () => void;
}

export function ContractCompactCard({
  contract,
  logoUrl,
  statusConfig,
  canSign,
  isDraft,
  onOpenDetail,
}: ContractCompactCardProps) {
  const StatusIcon = statusConfig.icon;

  const signed =
    Number(!!contract.contractor_signed_at) +
    Number(!!contract.homeowner_signed_at);
  return (
    <button
      type='button'
      onClick={onOpenDetail}
      className='block w-full min-w-0 overflow-hidden rounded-2xl border border-[#cdded5] bg-white text-left shadow-sm hover:border-[#247258] focus-visible:ring-2 focus-visible:ring-[#247258]'
    >
      <span className='flex flex-wrap items-center justify-between gap-3 bg-[#155547] p-5 text-white'>
        <span className='flex items-center gap-3'>
          {logoUrl ? (
            <Image
              width={40}
              height={40}
              alt=''
              src={logoUrl}
              className='rounded-lg bg-white p-1'
            />
          ) : (
            <Building2 size={24} />
          )}
          <span>
            <strong className='block text-base'>Contract Agreement</strong>
            <span className='text-sm'>
              Ref {contract.id.slice(0, 8).toUpperCase()}
            </span>
          </span>
        </span>
        <span
          className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${statusConfig.bg} ${statusConfig.text} ${statusConfig.border}`}
        >
          <StatusIcon size={16} />
          {statusConfig.label}
        </span>
      </span>
      <span className='block space-y-4 p-5'>
        <span className='flex flex-wrap items-center gap-x-6 gap-y-3'>
          <span>
            <span className='block text-sm text-[#405c50]'>
              {signed === 2 ? 'Agreed amount' : 'Contract amount'}
            </span>
            <strong className='text-2xl tabular-nums'>
              {formatCurrency(contract.amount)}
            </strong>
          </span>
          {contract.title && (
            <span className='min-w-0 flex-[1_1_12rem] font-medium [overflow-wrap:anywhere]'>
              {contract.title}
            </span>
          )}
        </span>
        <span className='flex flex-wrap items-center justify-between gap-3 border-t border-[#d9e6df] pt-3 text-sm'>
          <span>{signed} of 2 signatures</span>
          <span className='inline-flex min-h-10 items-center gap-2 font-semibold text-[#145947]'>
            {canSign && !isDraft ? 'Review & Sign Contract' : 'View contract'}
            <ArrowRight size={16} />
          </span>
        </span>
      </span>
    </button>
  );
}
