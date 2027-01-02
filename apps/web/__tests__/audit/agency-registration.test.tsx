import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RegisterForm } from '@/app/register/RegisterForm';
import PrivacyPolicyPage from '@/app/privacy/page';
import {
  AGENCY_REGISTRATION_PATH,
  AGENCY_DEMO_PATH,
} from '@/lib/marketing/public-journey';
import { isAllowedRedirect } from '@/lib/utils/safe-redirect';
import { registerSchema } from '@/lib/validation/schemas-auth';

const state = vi.hoisted(() => ({
  search: '',
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => state,
}));
vi.mock('@/lib/hooks/useCSRF', () => ({
  useCSRF: () => ({ csrfToken: 'test-csrf', loading: false }),
}));
vi.mock('@/app/register/RegisterBrandPanel', () => ({ LeafMark: () => null }));
vi.mock('@/components/legal/LegalPageLayout', () => ({
  LegalPageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/CookiePreferencesButton', () => ({
  CookiePreferencesButton: () => null,
}));

const post = vi.fn();
beforeEach(() => {
  state.search = AGENCY_REGISTRATION_PATH.split('?')[1];
  post.mockReset().mockResolvedValue({
    ok: true,
    json: async () => ({ requiresEmailVerification: true }),
  });
  vi.stubGlobal('fetch', post);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function fill(phone = '07700900001') {
  const values = {
    ...(document.getElementById('reg-company') && {
      company: '  Test Lettings  ',
      portfolioSize: '135',
    }),
    firstName: 'Alex',
    lastName: 'Test',
    email: 'alex@example.invalid',
    phone,
    password: 'OnlyForTests8!',
    confirmPassword: 'OnlyForTests8!',
  };
  for (const [name, value] of Object.entries(values)) {
    fireEvent.change(document.getElementById('reg-' + name)!, {
      target: { value },
    });
  }
  fireEvent.click(screen.getByRole('checkbox'));
}
async function submitAndVerify(role: string, redirect: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  const link = await screen.findByRole('link', {
    name: 'Sign in after verification',
  });
  expect(post).toHaveBeenCalledTimes(1);
  const [url, options] = post.mock.calls[0];
  expect(url).toBe('/api/auth/register');
  expect(options.headers['x-csrf-token']).toBe('test-csrf');
  const body = JSON.parse(options.body);
  // Validate the actual browser payload against the API's strict schema.
  expect(registerSchema.safeParse(body).success).toBe(true);
  expect(registerSchema.safeParse({ ...body, role: 'agency' }).success).toBe(
    false
  );
  expect(
    registerSchema.safeParse({ ...body, termsAccepted: false }).success
  ).toBe(false);
  expect(body).toMatchObject({
    role,
    termsAccepted: true,
    email: 'alex@example.invalid',
  });
  const agency = { name: 'Test Lettings', portfolioSize: 135 };
  if (redirect === '/agency') expect(body.agency).toEqual(agency);
  for (const bad of [
    { ...agency, plan: 'agency' },
    { ...agency, portfolioSize: 0 },
    { ...agency, portfolioSize: 1.5 },
    { ...agency, name: ' ' },
  ]) {
    expect(registerSchema.safeParse({ ...body, agency: bad }).success).toBe(
      false
    );
  }
  expect(
    registerSchema.safeParse({ ...body, role: 'contractor', agency }).success
  ).toBe(false);
  expect(Object.keys(body).sort()).toEqual([
    ...(redirect === '/agency' ? ['agency'] : []),
    'email',
    'firstName',
    'lastName',
    'password',
    'phone',
    'role',
    'termsAccepted',
    'termsVersion',
  ]);
  expect(link).toHaveAttribute(
    'href',
    '/login?redirect=' + encodeURIComponent(redirect)
  );
  expect(isAllowedRedirect(redirect)).toBe(true);
  expect(state.push).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
}

describe('invited agency registration', () => {
  it('uses the work email, offers a demo and keeps permissions and billing separate', async () => {
    render(<RegisterForm />);
    expect(screen.getByRole('radio', { name: /Letting agency/ })).toBeChecked();
    expect(screen.getByLabelText(/Work email/)).toHaveAttribute(
      'type',
      'email'
    );
    expect(
      screen.getByRole('link', { name: /Request an agency demo/ })
    ).toHaveAttribute('href', AGENCY_DEMO_PATH);
    expect(
      screen.getByText(/Creating an account doesn’t start a subscription/)
    ).toBeVisible();
    fill();
    await submitAndVerify('homeowner', '/agency');
  });
  it('joins from a team invitation without an owner plan or company metadata', async () => {
    const token = 'b3fb4222-f7af-429c-be38-6be4404e17ac';
    state.search = 'role=agency&teamInvite=' + token;
    render(<RegisterForm />);
    expect(screen.getByLabelText('Join my team')).toBeChecked();
    expect(screen.queryByLabelText('Agency name')).toBeNull();
    fill();
    await submitAndVerify('homeowner', '/accept-invite?token=' + token);
  });
  it('requires company details for a new workspace and clears them for staff', async () => {
    render(<RegisterForm />);
    fill();
    fireEvent.change(screen.getByLabelText('Agency name'), {
      target: { value: ' ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Enter your agency name')).toBeVisible();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('Join my team'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByRole('link', { name: 'Sign in after verification' });
    expect(JSON.parse(post.mock.calls[0][1].body).agency).toBeUndefined();
  });
  it('requires a phone number and explicit consent', async () => {
    state.search = 'role=contractor';
    render(<RegisterForm />);
    fireEvent.click(screen.getByRole('radio', { name: /Letting agency/ }));
    fill('');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/Enter a phone number/)).toBeVisible();
    expect(screen.getByText(/You must accept the terms/)).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  });
  it('catches short numbers before submission and lets the user correct them', async () => {
    render(<RegisterForm />);
    fill('123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/Enter a valid phone number/)).toBeVisible();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Phone number'), {
      target: { value: '020 7946 0001' },
    });
    await submitAndVerify('homeowner', '/agency');
  });
  it('keeps the demo option available when registration is refused', async () => {
    post.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        error: { message: 'Database error saving new user' },
      }),
    });
    render(<RegisterForm />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(
      await screen.findByText(/Check that you used the email/)
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Request an agency demo' })
    ).toHaveAttribute('href', AGENCY_DEMO_PATH);
    expect(state.push).not.toHaveBeenCalled();
  });
  it.each([
    [/Hire trades/, 'homeowner', '/onboarding/homeowner'],
    [/Work on jobs/, 'contractor', '/contractor/onboarding'],
  ] as const)(
    'switches back to %s without retaining agency routing',
    async (name, role, path) => {
      render(<RegisterForm />);
      fireEvent.click(screen.getByRole('radio', { name }));
      await waitFor(() =>
        expect(screen.queryByLabelText(/Work email/)).toBeNull()
      );
      fill();
      await submitAndVerify(role, path);
    }
  );
  it('preserves tenant invitations over an agency deep link', async () => {
    state.search = 'role=agency&invite=fixture-token';
    render(<RegisterForm />);
    expect(screen.queryByRole('radio')).toBeNull();
    fill();
    await submitAndVerify(
      'homeowner',
      '/register/invitation?token=fixture-token'
    );
  });
});
it('publishes the company ICO reference and links to the same entry', () => {
  const { container } = render(<PrivacyPolicyPage />);
  expect(
    screen.getByRole('link', { name: /ICO registration ZC115779/ })
  ).toHaveAttribute('href', 'https://ico.org.uk/ESDWebPages/Entry/ZC115779');
  expect(container).not.toHaveTextContent(/ICO registration:?\s*pending/i);
});
