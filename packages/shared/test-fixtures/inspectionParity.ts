import {
  reviewInspectionDraft,
  hasReversedTenancyDates,
  MAX_INSPECTION_PHOTOS,
  type InspectionKind,
} from '../src/property-inspections';

export function inspectionParity(
  it: (name: string, test: () => void) => unknown,
  expect: (value: unknown) => { toBe: (expected: unknown) => unknown }
) {
  const tenancy = { starts_on: '2026-05-01', ends_on: '2026-06-30' };
  const photos = [{ id: 'ok' }, { id: 'deleted', deletion_pending: true }];
  const input = {
    inspectedOn: '2026-05-01',
    title: '  Handover  ',
    kind: 'check_in' as InspectionKind,
    notes: ' ',
    photoIds: [] as string[],
    reason: '',
    serverDateWarning: false,
    noIssues: false,
    confirmedNoEvidence: false,
  };

  const scenarios = [
    { name: 'empty check-in', changes: {}, blocked: true },
    {
      name: 'confirmed empty check-out',
      changes: { kind: 'check_out', confirmedNoEvidence: true },
      blocked: false,
      outcome: 'evidence_free',
    },
    { name: 'routine check', changes: { kind: 'routine' }, blocked: false },
    {
      name: 'no issues at end date',
      changes: { inspectedOn: '2026-06-30', noIssues: true },
      blocked: false,
      outcome: 'no_issues_found',
    },
    {
      name: 'selected deleted photo',
      changes: { photoIds: ['deleted'] },
      blocked: true,
    },
    {
      name: 'missing photo',
      changes: { photoIds: ['missing'] },
      blocked: true,
    },
    { name: 'available photo', changes: { photoIds: ['ok'] }, blocked: false },
    {
      name: 'late date',
      changes: { inspectedOn: '2026-07-01', notes: 'checked' },
      blocked: true,
    },
    {
      name: 'server date correction',
      changes: { serverDateWarning: true, noIssues: true },
      blocked: true,
      outcome: 'no_issues_found',
    },
    {
      name: 'agreed early visit',
      changes: {
        inspectedOn: '2026-04-30',
        reason: '  Agreed  ',
        notes: 'checked',
      },
      blocked: false,
      reason: 'Agreed',
    },
    {
      name: 'invalid date',
      changes: { inspectedOn: '2026-02-29', notes: 'checked' },
      blocked: true,
    },
  ] as const;
  for (const fixture of scenarios) {
    it('shared inspection rule – ' + fixture.name, () => {
      const decision = reviewInspectionDraft(
        {
          ...input,
          ...fixture.changes,
          photoIds:
            'photoIds' in fixture.changes ? [...fixture.changes.photoIds] : [],
        },
        tenancy,
        photos
      );
      expect(decision.blocked).toBe(fixture.blocked);
      expect(decision.fields.title).toBe('Handover');
      expect(decision.fields.outcome).toBe(
        'outcome' in fixture ? fixture.outcome : undefined
      );
      if (!decision.blocked)
        expect(decision.fields.date_exception_reason).toBe(
          'reason' in fixture ? fixture.reason : undefined
        );
    });
  }
  it('requires loaded evidence, enforces the photo limit and rejects reversed dates', () => {
    expect(
      reviewInspectionDraft({ ...input, noIssues: true }, tenancy, undefined)
        .blocked
    ).toBe(true);
    const many = Array.from({ length: MAX_INSPECTION_PHOTOS + 1 }, (_, i) => ({
      id: String(i),
    }));
    expect(
      reviewInspectionDraft(
        { ...input, photoIds: many.map((p) => p.id) },
        tenancy,
        many
      ).blocked
    ).toBe(true);
    expect(hasReversedTenancyDates('2026-05-01', '2026-04-30')).toBe(true);
    expect(hasReversedTenancyDates('2026-05-01', '')).toBe(false);
  });
}
