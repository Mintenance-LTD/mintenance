'use client';

import React from 'react';
import { Brain } from 'lucide-react';
import { DISCOVER_RADII_MILES } from '../discover-radius';

interface DiscoverFiltersProps {
  categories: string[];
  selectedCategory: string | null;
  onCategoryChange: (c: string | null) => void;
  /** Selected radius in miles. The database query uses kilometres. */
  selectedRadius: number;
  onRadiusChange: (r: number) => void;
  minBudget: number;
  onMinBudgetChange: (b: number) => void;
  aiAssessedOnly: boolean;
  onAiAssessedToggle: () => void;
  hasLocation: boolean;
}

const BUDGETS = [
  { value: 0, label: 'Any budget' },
  { value: 500, label: '£500+' },
  { value: 1000, label: '£1k+' },
  { value: 5000, label: '£5k+' },
];

export function DiscoverFilters({
  categories,
  selectedCategory,
  onCategoryChange,
  selectedRadius,
  onRadiusChange,
  minBudget,
  onMinBudgetChange,
  aiAssessedOnly,
  onAiAssessedToggle,
  hasLocation,
}: DiscoverFiltersProps) {
  const control =
    'min-h-11 min-w-0 rounded-xl border border-[var(--me-line)] bg-white px-3 text-sm font-medium';
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {hasLocation && (
        <div
          role='group'
          aria-label='Search radius'
          className='flex max-w-full overflow-auto rounded-xl bg-[var(--me-bg-2)] p-1'
        >
          {DISCOVER_RADII_MILES.map((r) => (
            <button
              type='button'
              key={r}
              aria-pressed={selectedRadius === r}
              onClick={() => onRadiusChange(r)}
              className='min-h-10 flex-1 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold transition-colors hover:bg-white aria-pressed:bg-[var(--me-brand)] aria-pressed:text-white'
            >
              {r} mi
            </button>
          ))}
        </div>
      )}
      <select
        aria-label='Trade'
        className={control}
        value={selectedCategory ?? ''}
        onChange={(e) => onCategoryChange(e.target.value || null)}
      >
        <option value=''>All trades</option>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())}
          </option>
        ))}
      </select>
      <select
        aria-label='Minimum budget'
        className={control}
        value={minBudget}
        onChange={(e) => onMinBudgetChange(Number(e.target.value))}
      >
        {BUDGETS.map((b) => (
          <option key={b.value} value={b.value}>
            {b.label}
          </option>
        ))}
      </select>
      <button
        type='button'
        aria-pressed={aiAssessedOnly}
        onClick={onAiAssessedToggle}
        className={
          control +
          ' inline-flex items-center gap-2 aria-pressed:bg-[var(--me-brand)] aria-pressed:text-white'
        }
      >
        <Brain size={16} aria-hidden />
        AI Assessed
      </button>
    </div>
  );
}
