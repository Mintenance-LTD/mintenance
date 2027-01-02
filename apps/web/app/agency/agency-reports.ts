export type Section = 'certificates' | 'spending' | 'contractors';
export type Certificate = {
  propertyId: string;
  property: string;
  room: string | null;
  kind: string | null;
  expiry: string | null;
};
export type Cost = {
  propertyId: string;
  property: string;
  landlordId: string | null;
  landlord: string | null;
  repairs: number;
  invoiced: number;
  paid: number;
};
export type Contractor = {
  name: string;
  sent: number;
  accepted: number;
  completed: number;
  minutes: number | null;
};
export type AgencyReport =
  | { section: 'certificates'; rows: Certificate[] }
  | { section: 'spending'; rows: Cost[] }
  | { section: 'contractors'; rows: Contractor[] };

export function londonDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function monthName(month: string) {
  return new Date(month + '-01T12:00:00Z').toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/London',
  });
}
export function pounds(pence: number) {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
  }).format(pence / 100);
}
export function timing(expiry: string | null, today: string) {
  if (!expiry) return 'Check records';
  const days = (Date.parse(expiry) - Date.parse(today)) / 86400000;
  if (!Number.isFinite(days)) return 'Check records';
  return days < 0
    ? 'Expired'
    : days <= 30
      ? 'Due within 30 days'
      : days <= 90
        ? 'Due in 31–90 days'
        : 'Later';
}
export function responseTime(minutes: number | null) {
  if (minutes === null) return '—';
  if (minutes < 60) return minutes + ' min';
  return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
}
export function totals(rows: Cost[]) {
  return rows.reduce(
    (a, r) => ({ invoiced: a.invoiced + r.invoiced, paid: a.paid + r.paid }),
    { invoiced: 0, paid: 0 }
  );
}
export function statementCsv(rows: Cost[], month: string, landlordId: string) {
  const statement = rows.filter(
    (row) => row.landlordId === landlordId && !!landlordId
  );
  if (!statement.length)
    throw new Error('Choose a landlord for the statement.');
  const field = (s: string) =>
    '"' +
    (/^[\s\u0000-\u001f]*[=+@-]/.test(s) ? "'" : '') +
    s.replace(/[\r\n\t]/g, ' ').replace(/"/g, '""') +
    '"';
  const money = (p: number) => (p / 100).toFixed(2);
  return [
    'Month,Landlord,Property,Work orders,Invoiced GBP,Paid GBP',
    ...statement.map((row) =>
      [
        field(month),
        field(row.landlord || ''),
        field(row.property),
        row.repairs,
        money(row.invoiced),
        money(row.paid),
      ].join(',')
    ),
  ].join('\r\n');
}
