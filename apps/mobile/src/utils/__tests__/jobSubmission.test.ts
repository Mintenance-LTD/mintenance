import { jobSubmission } from '../jobSubmission';
import { setOutboxAccount } from '../../services/offline/outboxSession';
jest.mock('expo-crypto', () => {
  let i = 0;
  return { randomUUID: () => String(++i) };
});

it('shares one upload and one submission ID for unchanged retries and rotates on edits', async () => {
  const submit = jobSubmission<{ photos: string[] }>();
  const prepare = jest.fn(async () => ({ photos: ['uploaded'] }));
  const draft = { title: 'test', photos: ['photo'] };
  const [first, second] = await Promise.all([
    submit(draft, prepare),
    submit(draft, prepare),
  ]);
  expect(first).toEqual(second);
  expect(prepare).toHaveBeenCalledTimes(1);
  const edited = await submit({ ...draft, photos: ['another'] }, prepare);
  expect(edited.submissionId).not.toBe(first.submissionId);
  expect(prepare).toHaveBeenCalledTimes(2);
});
it('rejects preparation finishing under another account and rotates on reauthentication', async () => {
  const submit = jobSubmission<{ photos: string[] }>();
  setOutboxAccount('a');
  try {
    const pending = submit('draft', async () => ({ photos: ['private'] }));
    setOutboxAccount('b');
    await expect(pending).rejects.toThrow('sign-in changed');
    const prepared = await submit('draft', async () => ({ photos: [] }));
    expect(prepared.photos).toEqual([]);
    setOutboxAccount('b', true);
    expect(
      (await submit('draft', async () => ({ photos: [] }))).submissionId
    ).not.toBe(prepared.submissionId);
  } finally {
    setOutboxAccount(null);
  }
});
