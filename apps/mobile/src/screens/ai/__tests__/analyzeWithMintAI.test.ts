import { toAnalysisResult, toMobileResult } from '../analyzeWithMintAI';

jest.mock('expo-image-manipulator', () => ({}));
jest.mock('../../../services/walkthrough/sampleSurface', () => ({}));

describe('toAnalysisResult', () => {
  it('uses canonical assessment confidence, repair cost, and advice', () => {
    const result = toAnalysisResult({
      damageAssessment: {
        damageType: 'water_damage',
        severity: 'significant',
        confidence: 87,
        description: 'Moisture is visible below the window.',
      },
      contractorAdvice: {
        estimatedCost: { min: 450, max: 900, recommended: 650 },
        repairNeeded: ['Stop the source of water ingress.'],
        recommendedTrades: ['damp_specialist'],
      },
      homeownerExplanation: {
        whatIsIt: 'Water is entering the wall assembly.',
        whatToDo: 'Arrange an inspection before redecorating.',
      },
    });

    expect(result.confidence).toBe(87);
    expect(result.estimatedCostMin).toBe(450);
    expect(result.estimatedCostMax).toBe(900);
    expect(result.recommendedActions).toEqual([
      'Stop the source of water ingress.',
      'Recommended trades: damp specialist',
      'Arrange an inspection before redecorating.',
      'Water is entering the wall assembly.',
    ]);
  });

  it('keeps warnings and the report link but hides speculative repairs for general damage', () => {
    const result = toAnalysisResult({
      assessmentId: 'concrete',
      damageAssessment: {
        damageType: 'general_damage',
        severity: 'early',
        confidence: 80,
      },
      probableCause: 'Foot traffic',
      safetyHazards: { criticalFlags: ['Check attachment'] },
      contractorAdvice: {
        estimatedCost: { min: 50, max: 100 },
        repairNeeded: ['Repair slab'],
      },
    });
    expect(result).toMatchObject({
      assessmentId: 'concrete',
      needsOnsiteInspection: true,
      recommendedActions: [],
      warnings: ['Check attachment'],
    });
    expect(result.probableCause).toBeUndefined();
    expect(result.severity).toBeUndefined();
    expect(result.estimatedCostMax).toBeUndefined();
  });

  it('does not invent confidence when the backend omits it', () => {
    const result = toAnalysisResult({
      damageAssessment: {
        damageType: 'general_damage',
        severity: 'early',
        description: 'Insufficient detail.',
      },
    });

    expect(result.confidence).toBeUndefined();
    expect(result.estimatedCostMin).toBeUndefined();
    expect(result.estimatedCostMax).toBeUndefined();
  });
});

describe('observation-only mobile response', () => {
  it('preserves visible findings without manufacturing costs or severity', () => {
    const response = {
      protocol: 'observation-only-v1' as const,
      assessmentId: 'test',
      visualEvidence: {
        photos: [
          {
            photoIndex: 0,
            observation: {
              outcome: 'no_visible_defect',
              observations: [],
              limitations: ['Visible region only.'],
            },
          },
        ],
      },
    };
    const result = toMobileResult(response);
    expect(result).toBe(response);
    for (const field of [
      'confidence',
      'severity',
      'estimatedCostMin',
      'estimatedCostMax',
    ])
      expect(result).not.toHaveProperty(field);
  });
});

it('does not invent findings for incomplete or uncertain evidence', () => {
  expect(() => toMobileResult({})).toThrow(/evidence/);
  expect(() =>
    toMobileResult({
      evidenceSufficient: false,
      damageAssessment: { damageType: 'crack' },
    })
  ).toThrow(/evidence/);
  const value = toAnalysisResult({
    needsOnsiteInspection: true,
    contractorAdvice: { estimatedCost: { min: 30, max: 80 } },
  });
  expect(value.severity).toBeUndefined();
  expect(value.estimatedCostMax).toBeUndefined();
});

it('withholds diagnosis, certainty, costs and advice on escalation', () => {
  const value = toAnalysisResult({
    decisionResult: { decision: 'escalate' },
    damageAssessment: {
      damageType: 'water_damage',
      confidence: 98,
      severity: 'dangerous',
    },
    contractorAdvice: {
      estimatedCost: { min: 200, max: 300 },
      repairNeeded: ['Speculative repair'],
    },
  });
  expect(value).toMatchObject({
    urgent: true,
    needsOnsiteInspection: true,
    damageType: 'Needs inspection',
    recommendedActions: [],
  });
  expect(value.estimatedCostMax).toBeUndefined();
  expect(value.confidence).toBeUndefined();
});
