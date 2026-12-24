import React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { ContractorProfileClient2025 } from '../ContractorProfileClient2025';

const helpers = vi.hoisted(() => ({
  refresh: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ refresh: helpers.refresh }),
}));
vi.mock('react-hot-toast', () => ({
  default: { success: helpers.success, error: helpers.error },
}));
vi.mock('@/lib/hooks/useCSRF', () => ({
  useCSRF: () => ({ getCsrfHeaders: () => ({ 'x-csrf-token': 'fixture' }) }),
}));
vi.mock('@/app/contractor/components/ContractorPageWrapper', () => ({
  ContractorPageWrapper: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('../PhotoUploadDialog', () => ({ PhotoUploadDialog: () => null }));
vi.mock('../SkillsManagementModal', () => ({
  SkillsManagementModal: () => null,
}));
vi.mock('@/components/ui/MotionDiv', () => ({
  MotionDiv: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  MotionButton: ({ children }: { children: React.ReactNode }) => (
    <button>{children}</button>
  ),
}));
const props = {
  contractor: {
    id: 'contractor',
    first_name: 'Pat',
    last_name: 'Taylor',
    email: 'pat@example.test',
    bio: 'Experienced fitter',
  },
  skills: [{ skill_name: 'Plumbing' }],
  completedJobs: [],
  posts: [],
  metrics: {
    profileCompletion: 93,
    averageRating: 4.5,
    totalReviews: 1,
    jobsCompleted: 12,
    winRate: 73,
    totalEarnings: 300,
    totalBids: 9,
  },
  reviews: [
    {
      id: 'review',
      rating: 5,
      comment: 'Great repair',
      created_at: '2026-07-01',
    },
  ],
};
const request = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', request);
  window.history.replaceState(null, '', '/contractor/profile');
});
afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});
describe.each(['mint-editorial', 'legacy'])(
  'routed profile for %s',
  (theme) => {
    beforeEach(() => {
      document.documentElement.dataset.theme = theme;
    });
    it('shows the profile, performance and account tools', () => {
      render(<ContractorProfileClient2025 {...props} />);
      expect(screen.getByText('Pat Taylor')).toBeTruthy();
      expect(screen.getByText('Experienced fitter')).toBeTruthy();
      expect(screen.getByText('73%')).toBeTruthy();
      expect(
        screen
          .getByRole('link', { name: /Privacy and data/ })
          .getAttribute('href')
      ).toBe('/contractor/settings?section=privacy');
      expect(
        screen
          .getByRole('link', { name: /Account and security/ })
          .getAttribute('href')
      ).toBe('/contractor/settings?section=account');
    });
    it('preserves saved links, query parameters and portfolio history', () => {
      window.history.replaceState(
        null,
        '',
        '/contractor/profile?tab=portfolio&from=menu'
      );
      const ui = render(
        <ContractorProfileClient2025 {...props} initialTab='portfolio' />
      );
      expect(
        screen
          .getByRole('button', { name: 'Portfolio' })
          .getAttribute('aria-pressed')
      ).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Reviews' }));
      expect(window.location.search).toContain('from=menu');
      ui.rerender(<ContractorProfileClient2025 {...props} />);
      expect(screen.getByText('Great repair')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
      expect(window.location.search).toBe('?from=menu');
    });
    it('shows a useful overview for a partial profile or unknown tab', () => {
      window.history.replaceState(null, '', '/contractor/profile?tab=unknown');
      render(
        <ContractorProfileClient2025
          {...props}
          contractor={{ id: 'c', email: 'pat@example.test' }}
          skills={[]}
          reviews={[]}
        />
      );
      expect(screen.getByText(/No bio provided/)).toBeTruthy();
      expect(screen.getAllByText('pat@example.test').length).toBeGreaterThan(0);
    });
    it('edits only the profile fields shown and leaves unrelated account data alone', async () => {
      request.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      });
      render(<ContractorProfileClient2025 {...props} />);
      fireEvent.click(screen.getByRole('button', { name: /Edit profile/i }));
      fireEvent.change(screen.getByPlaceholderText('First name'), {
        target: { value: ' Chris ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(helpers.refresh).toHaveBeenCalledTimes(1));
      const [url, options] = request.mock.calls[0]!;
      expect(url).toBe('/api/contractor/update-profile');
      expect(options.headers['x-csrf-token']).toBe('fixture');
      expect(Object.fromEntries(options.body.entries())).toEqual({
        firstName: 'Chris',
        lastName: 'Taylor',
        companyName: '',
        bio: 'Experienced fitter',
      });
    });
    it('leaves a rejected skills change visible and allows a successful retry', async () => {
      window.history.replaceState(null, '', '/contractor/profile?tab=services');
      request
        .mockResolvedValueOnce({
          ok: false,
          json: async () => ({ error: 'Not saved' }),
        })
        .mockResolvedValueOnce({ ok: true });
      render(<ContractorProfileClient2025 {...props} />);
      fireEvent.click(screen.getByRole('button', { name: /Edit profile/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Remove Plumbing' }));
      await waitFor(() =>
        expect(helpers.error).toHaveBeenCalledWith('Not saved')
      );
      expect(screen.getByText('Plumbing')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Remove Plumbing' }));
      expect(await screen.findByText('No skills added yet')).toBeTruthy();
    });
  }
);
