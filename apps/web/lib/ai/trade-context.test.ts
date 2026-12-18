import { it, expect } from 'vitest';
import { specificTrade } from './trade-context';
import { JobAnalysisService } from '../services/JobAnalysisService';
import { classifyJobDraft } from './job-draft-classifier';
it.each([
  ['Roof leak after rain', 'roofing'],
  ['Leaking gutter', 'roofing'],
  ['Pipe leaking in roof space', 'plumbing'],
  ['Kitchen tap dripping', 'plumbing'],
])('agrees on the trade for %s', async (text, expected) => {
  expect(classifyJobDraft(text).category).toBe(expected);
  expect(
    (await JobAnalysisService.analyzeJobDescription(text, text))
      .suggestedCategory
  ).toBe(expected);
});
it('does not infer a leak from a roof reference', () =>
  expect(specificTrade('Paint the roof')).toBeUndefined());
