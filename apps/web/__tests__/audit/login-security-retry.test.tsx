import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LoginForm } from '@/app/login/LoginForm';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps sign-in disabled on token failure and retries without submitting or losing input', async () => {
  const requests = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ token: 'fixture' }));
  vi.stubGlobal('fetch', requests);
  render(<LoginForm />);
  const submit = screen.getByRole('button', { name: 'Sign in' });
  const email = screen.getByLabelText('Email');
  fireEvent.change(email, { target: { value: 'example@example.test' } });
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(submit).toBeDisabled();
  fireEvent.click(retry);
  await waitFor(() => expect(submit).toBeEnabled());
  expect(email).toHaveValue('example@example.test');
  expect(requests.mock.calls.map(([url]) => url)).toEqual([
    '/api/csrf',
    '/api/csrf',
  ]);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});
