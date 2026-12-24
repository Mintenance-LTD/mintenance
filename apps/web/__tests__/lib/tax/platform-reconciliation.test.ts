import { describe, expect, it } from 'vitest';
import { reconcilePlatformYear } from '@/lib/services/tax/platform-reconciliation';
import { statementCsv } from '@/app/admin/tax/_components/types';

const ref = (n: number) =>
  '7459e42b-9e98-4106-b989-' + String(n).padStart(12, '0');
const seller = {
  sellerRef: ref(1),
  form: 'individual',
  legalName: true,
  address: true,
  residenceCountry: true,
  dateOfBirth: true,
  registrationNumber: false,
  taxIdentifier: true,
  vatRegistered: false,
  vatNumber: false,
  payoutAccountReviewed: true,
  identityVerified: true,
};
const base = {
  grossMinor: 10000,
  platformFeeMinor: 900,
  sellerProcessingFeeMinor: 100,
  taxWithheldMinor: 0,
  netMinor: 9000,
};
const correction = {
  grossMinor: -1000,
  platformFeeMinor: -90,
  sellerProcessingFeeMinor: -10,
  taxWithheldMinor: 0,
  netMinor: -900,
};
const empty = {
  grossMinor: 0,
  platformFeeMinor: 0,
  sellerProcessingFeeMinor: 0,
  taxWithheldMinor: 0,
  netMinor: 0,
};
const common = { sellerRef: ref(1), activityRef: ref(3) };
const credit = {
  ...common,
  type: 'credit',
  eventRef: ref(2),
  effectiveAt: '2026-03-31T22:59:59Z',
  ...base,
};
const adjustment = {
  ...common,
  type: 'adjustment',
  eventRef: ref(4),
  originalCreditRef: ref(2),
  effectiveAt: '2026-03-31T23:00:00Z',
  ...correction,
};
const input = {
  calendarYear: 2026,
  currency: 'GBP',
  sellers: [seller],
  events: [credit, adjustment],
  controls: [
    { quarter: 1, creditCount: 1, adjustmentCount: 0, ...base },
    { quarter: 2, creditCount: 0, adjustmentCount: 1, ...correction },
    { quarter: 3, creditCount: 0, adjustmentCount: 0, ...empty },
    { quarter: 4, creditCount: 0, adjustmentCount: 0, ...empty },
  ],
};

describe('calendar-year working papers', () => {
  it('uses UK local quarters, preserves signed corrections and separates fees from net', () => {
    const report = reconcilePlatformYear(input);
    expect(report.hasExceptions).toBe(false);
    expect(report.submission).toBe('not_performed');
    expect(report.totals.map((q) => q.balance.netMinor)).toEqual([
      9000, -900, 0, 0,
    ]);
    expect(report.bySeller[0].quarters[0].distinctActivitiesCredited).toBe(1);
    expect(report.bySeller[0].quarters[1].adjustments).toEqual(correction);
    expect(report.totals[0].credits).toEqual(base);
    expect(report.totals[1].distinctActivitiesCredited).toBe(0);
  });
  it('requires four independent controls and rejects duplicate or invalid events', () => {
    for (const value of [
      { ...input, controls: input.controls.slice(1) },
      { ...input, controls: [...input.controls.slice(1), input.controls[1]] },
      { ...input, events: [credit, credit] },
      { ...input, events: [{ ...credit, grossMinor: 1.01 }] },
      { ...input, events: [credit, { ...adjustment, sellerRef: ref(7) }] },
      {
        ...input,
        events: [{ ...credit, effectiveAt: '2025-12-31T23:59:59Z' }],
      },
      {
        ...input,
        events: [{ ...credit, effectiveAt: '2027-01-01T00:00:00Z' }],
      },
      { ...input, currency: 'USD' },
    ])
      expect(() => reconcilePlatformYear(value)).toThrow();
  });
  it('rejects identity values without leaking input into errors', () => {
    expect(() =>
      reconcilePlatformYear({
        ...input,
        sellers: [{ ...seller, identifier: 'sensitive-data' }],
      })
    ).toThrow(/^Invalid or unrecognised working paper fields$/);
  });
  it('retains unprofiled earners and highlights differences with the control ledger', () => {
    const value = reconcilePlatformYear({
      ...input,
      sellers: [],
      events: [{ ...credit, netMinor: 1 }],
    });
    expect(value.bySeller[0].identityGaps).toEqual(['seller_record_missing']);
    expect(value.hasExceptions).toBe(true);
    expect(value.exceptions[0].reason).toBe('amounts_do_not_reconcile');
    expect(value.controlExceptions).toContainEqual({
      quarter: 1,
      field: 'netMinor',
      ledger: 9000,
      extract: 1,
    });
  });
  it('reports missing registration details and prior-period adjustments separately', () => {
    const value = reconcilePlatformYear({
      ...input,
      sellers: [{ ...seller, form: 'entity', vatRegistered: true }],
      events: [adjustment],
    });
    expect(value.bySeller[0].identityGaps).toEqual([
      'registrationNumber',
      'vatNumber',
    ]);
    expect(value.exceptions[0].reason).toBe('original_credit_outside_extract');
  });
  it('does not turn an empty extract into evidence of non-reportability', () => {
    const value = reconcilePlatformYear({
      ...input,
      events: [],
      controls: [1, 2, 3, 4].map((quarter) => ({
        quarter,
        ...empty,
        creditCount: 0,
        adjustmentCount: 0,
      })),
    });
    expect(value).toMatchObject({
      hasExceptions: true,
      noEvents: true,
      scopeDecision: 'requires_independent_review',
    });
  });
  it('exports only internal statement status and an opaque contractor reference', () => {
    const row = {
      contractorId: ref(1),
      contractorName: 'Example',
      email: 'person@example.test',
      grossEarnings: 500,
      netPaid: 450,
      statementGenerated: true,
      statementFiled: true,
    };
    const csv = statementCsv([row]);
    expect(csv).toContain('Marked internally');
    expect(csv).not.toMatch(/Example|person|filed|HMRC/i);
    expect(() => statementCsv([{ ...row, contractorId: '=1' }])).toThrow();
  });
});
