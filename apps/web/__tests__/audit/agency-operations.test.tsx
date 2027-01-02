import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgencyInsights } from '@/app/agency/AgencyInsights';
import { AgencyOverview } from '@/app/agency/AgencyOverview';
import {
  londonDate,
  timing,
  totals,
  statementCsv,
  responseTime,
} from '@/app/agency/agency-reports';
import { TenantReportForm } from '@/app/report/[token]/TenantReportForm';
const workspace = {
  id: 'w',
  role: 'owner',
  isBillingOwner: true,
  name: 'Front Street',
};
const charge = {
  property: 'No. 2',
  propertyId: 'p',
  repairs: 1,
  landlord: 'Example A',
  landlordId: 'one',
  invoiced: 4590,
  paid: 1900,
};
const other = {
  ...charge,
  property: 'No. 3',
  propertyId: 'p2',
  landlord: 'Example B',
  landlordId: 'two',
  paid: -1200,
};
function mockRows(rows: unknown[], mismatch = false) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const params = Object.fromEntries(
        new URL(path, 'https://mintenance.example').searchParams
      );
      return Response.json({
        ...params,
        orgId: mismatch ? 'other' : params.orgId,
        rows,
      });
    })
  );
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});
describe('agency reports', () => {
  it('uses the UK calendar and distinguishes missing dates from expired ones', () => {
    expect(londonDate(new Date('2027-06-30T23:01:00Z'))).toBe('2027-07-01');
    expect(
      [
        null,
        '2026-12-31',
        '2027-01-01',
        '2027-01-31',
        '2027-02-01',
        '2027-04-02',
      ].map((d) => timing(d, '2027-01-01'))
    ).toEqual([
      'Check records',
      'Expired',
      'Due within 30 days',
      'Due within 30 days',
      'Due in 31–90 days',
      'Later',
    ]);
    expect(responseTime(135)).toBe('2h 15m');
    expect(responseTime(null)).toBe('—');
  });
  it('keeps negative adjustments, scopes the CSV and quotes formula-like data', () => {
    expect(totals([charge, other])).toEqual({ invoiced: 9180, paid: 700 });
    const csv = statementCsv(
      [{ ...charge, property: ' =SUM(2,3)' }, other],
      '2027-01',
      'one'
    );
    expect(csv).toContain("' =SUM(2,3)");
    expect(csv).toContain('45.90,19.00');
    expect(csv).not.toContain('Example B');
    expect(() => statementCsv([charge], '2027-01', '')).toThrow();
  });
  it('keeps exports hidden until a landlord is selected and excludes other properties', async () => {
    mockRows([charge, other]);
    render(<AgencyInsights workspace={workspace} section='spending' />);
    await screen.findByText('No. 3');
    expect(screen.queryByText('Download CSV')).toBeNull();
    fireEvent.change(screen.getByLabelText('Landlord statement'), {
      target: { value: 'one' },
    });
    expect(screen.getByText('Download CSV')).toBeVisible();
    expect(screen.queryByText('No. 3')).toBeNull();
    expect(
      document.querySelector('#agency-statement')?.textContent
    ).not.toContain('Example B');
    fireEvent.change(screen.getByLabelText('Reporting month'), {
      target: { value: '2024-06' },
    });
    expect(await screen.findByText('No. 3')).toBeVisible();
    expect(screen.queryByText('Download CSV')).toBeNull();
  });
  it('filters expiry records by search and date', async () => {
    mockRows([
      {
        propertyId: 'p',
        kind: 'gas_safety',
        room: null,
        property: 'Oak',
        expiry: '2000-06-07',
      },
      {
        propertyId: 'p2',
        kind: null,
        room: null,
        property: 'Beech',
        expiry: null,
      },
    ]);
    render(<AgencyInsights workspace={workspace} section='certificates' />);
    await screen.findByText('Oak');
    fireEvent.change(screen.getByLabelText('Expiry window'), {
      target: { value: 'Expired' },
    });
    expect(screen.queryByText('Beech')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search certificates'), {
      target: { value: 'gas safety' },
    });
    expect(screen.getByText('Oak')).toBeVisible();
  });
  it('rejects a response for a different agency', async () => {
    mockRows([{ name: 'Private contractor', minutes: 100 }], true);
    render(<AgencyInsights workspace={workspace} section='contractors' />);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('Private contractor')).toBeNull();
  });
  it('ignores a spending deep link for coordinators', async () => {
    window.history.replaceState({}, '', '/agency?view=spending');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          orgId: 'w',
          team: 1,
          properties: 1,
          open: 0,
          urgent: 0,
          overdue: 0,
          latest: [],
        })
      )
    );
    render(
      <AgencyOverview
        workspace={{
          ...workspace,
          role: 'maintenance_coordinator',
          isBillingOwner: false,
        }}
        userId='id'
        refresh={() => {}}
      />
    );
    expect(await screen.findByText('Repair queue')).toBeVisible();
    expect(screen.getByText('Certificates')).toBeVisible();
    for (const label of [
      'Spending',
      'Contractors',
      'Properties & imports',
      'Manage subscription',
    ])
      expect(screen.queryByText(label)).toBeNull();
  });
  it('shows the property team on the reporting form without requiring a tenant login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          property: { property_name: 'Flat', address: '1 Example' },
          agency: {
            displayName: 'Park Lettings',
            accentColour: '#124455',
            logoBase64: null,
          },
        })
      )
    );
    render(<TenantReportForm token='test' />);
    expect(await screen.findByText('Park Lettings')).toBeVisible();
    expect(screen.getByText('Tell us what needs fixing')).toBeVisible();
  });
});
