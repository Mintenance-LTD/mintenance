import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ContactForm from '@/app/contact/components/ContactForm';

const params = new URLSearchParams('category=agency-demo');
vi.mock('next/navigation', () => ({ useSearchParams: () => params }));
vi.mock('@/lib/hooks/useCSRF', () => ({
  useCSRF: () => ({ csrfToken: 'test-csrf', loading: false }),
}));
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));
afterEach(() => vi.unstubAllGlobals());

it('keeps a single stable hint as the buyer moves from message to consent', async () => {
  const post = vi
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'Success' }),
    });
  vi.stubGlobal('fetch', post);
  render(<ContactForm />);
  const hint = 'Tell us how we can help (minimum 10 characters)';
  const initialHint = screen.getByText(hint);
  const fields = {
    name: 'Sam Test',
    email: 'synthetic@example.invalid',
    'property-count': '125',
    message: 'Please show the repair workflow.',
  };
  for (const [field, value] of Object.entries(fields)) {
    const input = document.getElementById('contact-' + field)!;
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  }
  expect(screen.getAllByText(hint)).toEqual([initialHint]);
  expect(screen.queryByText(/Email verified|Message looks great/i)).toBeNull();
  const consent = screen.getByRole('checkbox');
  expect(consent).not.toBeChecked();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(consent);
  expect(consent).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Send demo request' }));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  const [url, opts] = post.mock.calls[0];
  expect(url).toBe('/api/contact');
  expect(opts.headers['x-csrf-token']).toBe('test-csrf');
  expect(JSON.parse(opts.body)).toMatchObject({
    category: 'agency-demo',
    propertyCount: 125,
    consent: true,
  });
  await waitFor(() => expect(consent).not.toBeChecked());
});
