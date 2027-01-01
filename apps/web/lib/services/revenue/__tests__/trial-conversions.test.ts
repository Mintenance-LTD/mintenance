const { from, logError } = vi.hoisted(() => ({
  from: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { from } }));
vi.mock('@mintenance/shared', () => ({ logger: { error: logError } }));

import { RevenueAnalytics } from '../RevenueAnalytics';

const start = '2027-01-01T10:00:00.000Z';
const end = '2027-01-31T10:00:00.000Z';
const future = '2027-03-01T10:00:00.000Z';
const trial = (id: string, role = 'homeowner') => ({
  user_id: id,
  subscription_id: 'sub_' + id,
  started_at: start,
  trial_end: end,
  role,
});
const receipt = (id: string, key: number) => ({
  user_id: id,
  subscription_id: 'sub_' + id,
  invoice_id: 'in_' + key,
  status: 'paid',
  amount_paid: 2499,
  paid_at: end,
});

type Row = Record<string, string | number | null>;

// Exercise the service's filters and page ranges. The fake server can
// return fewer rows than requested, as PostgREST can do in production.
function ledger(trials: Row[], payments: Row[], limit = 1000) {
  const tables: Record<string, Row[]> = {
    subscription_trials: trials,
    invoice_payments: payments,
  };
  from.mockImplementation((table: string) => {
    let rows = [...tables[table]];
    return {
      select(_columns: string, options: { count: string }) {
        expect(options.count).toBe('exact');
        return this;
      },
      not(column: string, _op: string, value: null) {
        rows = rows.filter((row) => row[column] !== value);
        return this;
      },
      in(column: string, ids: string[]) {
        rows = rows.filter((row) => ids.includes(String(row[column])));
        return this;
      },
      eq(column: string, value: string) {
        rows = rows.filter((row) => row[column] === value);
        return this;
      },
      gt(column: string, value: number) {
        rows = rows.filter((row) => Number(row[column]) > value);
        return this;
      },
      lte(column: string, value: string) {
        rows = rows.filter(
          (row) => Date.parse(String(row[column])) <= Date.parse(value)
        );
        return this;
      },
      order(column: string) {
        rows.sort((a, b) => String(a[column]).localeCompare(String(b[column])));
        return this;
      },
      async range(first: number, last: number) {
        return {
          data: rows.slice(first, Math.min(last + 1, first + limit)),
          count: rows.length,
          error: null,
        };
      },
    };
  });
}

describe('admin trial-to-paid conversion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-02-15T00:00:00Z'));
    from.mockReset();
    logError.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts each paid trial once across both roles and keeps running trials in the denominator', async () => {
    ledger(
      [
        trial('home'),
        trial('business', 'contractor'),
        {
          ...trial('open'),
          started_at: null,
          trial_end: null,
          subscription_id: null,
        },
        { ...trial('running'), trial_end: future },
      ],
      [
        receipt('home', 1),
        { ...receipt('home', 2), paid_at: '2027-02-08T10:00:00Z' },
        {
          ...receipt('business', 3),
          amount_paid: '29000.00',
          created_at: start,
          paid_at: '2027-02-01T10:00:00Z',
        },
        receipt('running', 4),
      ],
      1
    );
    expect(await RevenueAnalytics.getTrialConversionRate()).toEqual({
      totalTrials: 3,
      convertedTrials: 2,
      conversionRate: 66.67,
    });
  });

  it('rejects unpaid, initial, pre-end, undated, future and mismatched receipts', async () => {
    ledger(
      [trial('a'), trial('b', 'contractor')],
      [
        { ...receipt('a', 1), amount_paid: 0 },
        { ...receipt('b', 2), status: 'failed' },
        { ...receipt('a', 3), subscription_id: 'sub_old' },
        { ...receipt('a', 4), user_id: 'b' },
        { ...receipt('b', 5), paid_at: '2027-01-31T09:59:59Z' },
        { ...receipt('b', 6), paid_at: null },
        { ...receipt('a', 7), paid_at: future },
        { ...receipt('a', 8), status: 'open' },
        { ...receipt('a', 9), amount_paid: -1 },
        { ...receipt('a', 10), subscription_id: null },
      ]
    );
    expect(await RevenueAnalytics.getTrialConversionRate()).toEqual({
      totalTrials: 2,
      convertedTrials: 0,
      conversionRate: 0,
    });
  });

  it('distinguishes no starts from a failed lookup', async () => {
    ledger([], []);
    expect(await RevenueAnalytics.getTrialConversionRate()).toEqual({
      totalTrials: 0,
      convertedTrials: 0,
      conversionRate: 0,
    });
    expect(from).toHaveBeenCalledTimes(1);
    expect(logError).not.toHaveBeenCalled();
  });

  it('returns unavailable instead of reporting zero or partial data if the ledger fails', async () => {
    ledger([trial('a')], []);
    const original = from.getMockImplementation()!;
    from.mockImplementation((table: string) => {
      if (table === 'invoice_payments') throw new Error('test outage');
      return original(table);
    });
    expect(await RevenueAnalytics.getTrialConversionRate()).toBeNull();
    expect(logError).toHaveBeenCalledOnce();
  });

  it('discards a partial result if the page count changes during collection', async () => {
    const rows = [trial('a'), trial('b')];
    ledger(rows, [], 1);
    const original = from.getMockImplementation()!;
    from.mockImplementation((table: string) => {
      if (table === 'invoice_payments') rows.push(trial('new'));
      return original(table);
    });
    expect(await RevenueAnalytics.getTrialConversionRate()).toBeNull();
  });

  it('does not count the same account twice if pages overlap', async () => {
    ledger([trial('a'), trial('a')], [receipt('a', 1)], 1);
    expect(await RevenueAnalytics.getTrialConversionRate()).toBeNull();
  });

  it('does not count incomplete pages as zero conversions', async () => {
    ledger([trial('a')], [], 0);
    expect(await RevenueAnalytics.getTrialConversionRate()).toBeNull();
  });
});
