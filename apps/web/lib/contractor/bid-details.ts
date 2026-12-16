export function canViewBidJob(
  job: {
    status: string;
    contractor_id?: string | null;
    archived_at?: string | null;
  },
  hasOwnBid: boolean
): boolean {
  return (
    hasOwnBid ||
    (!job.archived_at && !job.contractor_id && job.status === 'posted')
  );
}

export function formatJobBudget(value: unknown): string {
  const amount =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : NaN;
  return Number.isFinite(amount) && amount > 0
    ? new Intl.NumberFormat('en-GB', {
        style: 'currency',
        currency: 'GBP',
      }).format(amount)
    : 'Not specified';
}

/** Legacy jobs contain both text lists and structured requirements. */
export function requirementLines(value: unknown, depth = 0): string[] {
  if (depth > 4 || value == null) return [];
  if (typeof value === 'string')
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  if (Array.isArray(value))
    return value.flatMap((item) => requirementLines(item, depth + 1));
  if (typeof value === 'number')
    return Number.isFinite(value) ? [String(value)] : [];
  if (typeof value === 'boolean') return [value ? 'Yes' : 'No'];
  if (typeof value === 'object')
    return Object.entries(value).flatMap(([key, item]) => {
      const field = key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
      if (/(^|_)(id|ids|uuid|token|secret|code|metadata)$/.test(field))
        return [];
      if (field === 'contractor_before_photos') {
        return item === true
          ? ['Take photos on site before starting work']
          : [];
      }
      if (field === 'schedule_cycle_due' || field === 'preferred_start_date') {
        if (typeof item !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item))
          return [];
        const date = new Date(item + 'T00:00:00Z');
        if (
          !Number.isFinite(date.valueOf()) ||
          date.toISOString().slice(0, 10) !== item
        )
          return [];
        return [
          (field === 'schedule_cycle_due'
            ? 'Recurring maintenance due '
            : 'Preferred start on ') +
            date.toLocaleDateString('en-GB', {
              dateStyle: 'long',
              timeZone: 'UTC',
            }),
        ];
      }
      const details = requirementLines(item, depth + 1);
      const label = key.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
      return details.length ? [`${label}: ${details.join('; ')}`] : [];
    });
  return [];
}

// Marketplace clients only receive the public brief. Never serialise the
// schedule record, private access instructions or arbitrary object fields.
export function publicJobInstructions(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const raw = value as Record<string, unknown>;
  // The job editor writes user-facing requirements as { items: string[] }.
  // Older jobs used a bare list. Never recurse into structured entries.
  const items = Array.isArray(value) ? value : raw.items;
  const instructions = Array.isArray(items)
    ? items
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  return [
    ...instructions,
    ...requirementLines({
      schedule_cycle_due: raw.schedule_cycle_due,
      preferred_start_date: raw.preferred_start_date,
      contractor_before_photos: raw.contractor_before_photos,
      materials_included:
        typeof raw.materials_included === 'boolean'
          ? raw.materials_included
          : undefined,
    }),
  ];
}
