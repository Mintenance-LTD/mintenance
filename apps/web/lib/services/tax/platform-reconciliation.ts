import { z } from 'zod';

// An offline finance working paper. The operator supplies payment/credit
// events, including corrections, and independently calculated ledger controls.
// No names, bank details, encrypted identifiers, addresses or free text.
const ref = z.string().uuid().toLowerCase();
const money = z.number().int();
const amounts = {
  grossMinor: money,
  platformFeeMinor: money,
  sellerProcessingFeeMinor: money,
  taxWithheldMinor: money,
  netMinor: money,
};
const fields = Object.keys(amounts) as (keyof typeof amounts)[];
const line = {
  eventRef: ref,
  sellerRef: ref,
  activityRef: ref,
  effectiveAt: z.iso.datetime({ offset: true }),
  ...amounts,
};
const event = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('credit'), ...line }),
  z.strictObject({
    type: z.literal('adjustment'),
    originalCreditRef: ref,
    ...line,
  }),
]);
const seller = z.strictObject({
  sellerRef: ref,
  form: z.enum(['individual', 'entity', 'unknown']),
  legalName: z.boolean(),
  address: z.boolean(),
  residenceCountry: z.boolean(),
  dateOfBirth: z.boolean(),
  registrationNumber: z.boolean(),
  taxIdentifier: z.boolean(),
  vatRegistered: z.boolean().nullable(),
  vatNumber: z.boolean(),
  payoutAccountReviewed: z.boolean(),
  identityVerified: z.boolean(),
});
const controls = z.strictObject({
  quarter: z.number().int().min(1).max(4),
  creditCount: z.number().int().nonnegative(),
  adjustmentCount: z.number().int().nonnegative(),
  ...amounts,
});
const input = z.strictObject({
  calendarYear: z.number().int().min(2020).max(2100),
  currency: z.literal('GBP'),
  sellers: z.array(seller),
  events: z.array(event),
  controls: z.array(controls).length(4),
});

const localDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: 'numeric',
});
function quarterFor(stamp: string, year: number) {
  const parts = localDate.formatToParts(new Date(stamp));
  if (Number(parts.find((p) => p.type === 'year')?.value) !== year)
    throw new Error('Event outside calendar year');
  return Math.floor(
    (Number(parts.find((p) => p.type === 'month')?.value) - 1) / 3
  );
}

function identityGaps(value?: z.infer<typeof seller>) {
  if (!value) return ['seller_record_missing'];
  const gaps: string[] = [];
  for (const key of [
    'legalName',
    'address',
    'residenceCountry',
    'taxIdentifier',
    'identityVerified',
    'payoutAccountReviewed',
  ] as const)
    if (!value[key]) gaps.push(key);
  if (value.form === 'unknown') gaps.push('legalForm');
  if (value.form === 'individual' && !value.dateOfBirth)
    gaps.push('dateOfBirth');
  if (value.form === 'entity' && !value.registrationNumber)
    gaps.push('registrationNumber');
  if (value.vatRegistered === null) gaps.push('vatStatus');
  if (value.vatRegistered && !value.vatNumber) gaps.push('vatNumber');
  return gaps;
}

function emptyAmounts() {
  return {
    grossMinor: 0,
    platformFeeMinor: 0,
    sellerProcessingFeeMinor: 0,
    taxWithheldMinor: 0,
    netMinor: 0,
  };
}
function quarters() {
  return [1, 2, 3, 4].map((quarter) => ({
    quarter,
    creditCount: 0,
    adjustmentCount: 0,
    distinctActivitiesCredited: 0,
    credits: emptyAmounts(),
    adjustments: emptyAmounts(),
    balance: emptyAmounts(),
  }));
}
type Entry = z.infer<typeof event>;
function add(
  q: ReturnType<typeof quarters>[number],
  row: Entry,
  firstActivity: boolean
) {
  const target = row.type === 'credit' ? q.credits : q.adjustments;
  if (row.type === 'credit') q.creditCount++;
  else q.adjustmentCount++;
  if (firstActivity) q.distinctActivitiesCredited++;
  for (const key of fields) {
    target[key] += row[key];
    q.balance[key] += row[key];
    if (
      !Number.isSafeInteger(target[key]) ||
      !Number.isSafeInteger(q.balance[key])
    )
      throw new Error('Amounts exceed safe integer range');
  }
}
export function reconcilePlatformYear(raw: unknown) {
  const parsed = input.safeParse(raw);
  if (!parsed.success)
    throw new Error('Invalid or unrecognised working paper fields');
  const { calendarYear, currency, sellers, events, controls } = parsed.data;
  const records = new Map(sellers.map((s) => [s.sellerRef, s]));
  const transactions = new Map(events.map((e) => [e.eventRef, e]));
  if (
    records.size !== sellers.length ||
    transactions.size !== events.length ||
    new Set(controls.map((c) => c.quarter)).size !== 4
  )
    throw new Error('Duplicate seller, event or control quarter');
  const totals = quarters();
  const summaries = new Map<string, ReturnType<typeof quarters>>();
  const activities = new Map<string, Set<number>>();
  const exceptions: { eventRef: string; reason: string }[] = [];
  for (const row of events) {
    const q = quarterFor(row.effectiveAt, calendarYear);
    const key = row.sellerRef + '/' + row.activityRef;
    const seen = activities.get(key) ?? new Set<number>();
    const firstCredit = row.type === 'credit' && !seen.has(q);
    if (row.type === 'credit') {
      if (row.grossMinor <= 0 || fields.some((k) => row[k] < 0))
        throw new Error('Invalid credit sign');
      if (firstCredit && seen.size > 0)
        exceptions.push({
          eventRef: row.eventRef,
          reason: 'activity_credited_in_multiple_quarters',
        });
      seen.add(q);
      activities.set(key, seen);
    } else {
      const source = transactions.get(row.originalCreditRef);
      if (!source)
        exceptions.push({
          eventRef: row.eventRef,
          reason: 'original_credit_outside_extract',
        });
      else if (
        source.type !== 'credit' ||
        source.sellerRef !== row.sellerRef ||
        source.activityRef !== row.activityRef ||
        Date.parse(source.effectiveAt) > Date.parse(row.effectiveAt)
      )
        throw new Error('Adjustment reference mismatch');
    }
    if (
      BigInt(row.netMinor) +
        BigInt(row.platformFeeMinor) +
        BigInt(row.sellerProcessingFeeMinor) +
        BigInt(row.taxWithheldMinor) !==
      BigInt(row.grossMinor)
    )
      exceptions.push({
        eventRef: row.eventRef,
        reason: 'amounts_do_not_reconcile',
      });
    const detail = summaries.get(row.sellerRef) ?? quarters();
    add(detail[q], row, firstCredit);
    add(totals[q], row, firstCredit);
    summaries.set(row.sellerRef, detail);
  }
  const controlExceptions = controls.flatMap((c) => {
    const q = totals[c.quarter - 1];
    const balances = {
      ...q.balance,
      creditCount: q.creditCount,
      adjustmentCount: q.adjustmentCount,
    };
    return ([...fields, 'creditCount', 'adjustmentCount'] as const)
      .filter((field) => balances[field] !== c[field])
      .map((field) => ({
        quarter: c.quarter,
        field,
        ledger: c[field],
        extract: balances[field],
      }));
  });
  const bySeller = [...summaries.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([sellerRef, detail]) => ({
      sellerRef,
      identityGaps: identityGaps(records.get(sellerRef)),
      quarters: detail,
    }));
  return {
    purpose: 'internal_reconciliation_only',
    calendarYear,
    currency,
    timeZone: 'Europe/London',
    scopeDecision: 'requires_independent_review',
    submission: 'not_performed',
    sellerCopies: 'not_generated',
    hasExceptions:
      events.length === 0 ||
      !!exceptions.length ||
      !!controlExceptions.length ||
      bySeller.some((s) => s.identityGaps.length > 0),
    noEvents: events.length === 0,
    totals,
    controlExceptions,
    exceptions,
    bySeller,
  };
}
