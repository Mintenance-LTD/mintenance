import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BidSubmissionClient2025 } from '@/app/contractor/(dashboard)/bid/[jobId]/components/BidSubmissionClient2025';
import { getCsrfToken } from '@/lib/csrf-client';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn() } }));
const job = {
  id: 'job',
  title: 'Garden maintenance',
  homeowner: { first_name: 'Taylor' },
};
const proposal =
  'I will mow the lawn, trim the hedge and take away the garden waste.';
const mockFetch = vi.fn();
const posts = (path: string) =>
  mockFetch.mock.calls.filter(([url]) => url === path);
const bid = '/api/contractor/submit-bid';
const pricing = '/api/agents/pricing/suggest';
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const open = () =>
  render(<BidSubmissionClient2025 job={job} platformFeeRate={0.05} />);
function complete() {
  fill('Your proposal', proposal);
  fill('Duration (days)', '2');
  fill('Proposed start date', '2099-05-02');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', mockFetch);
  mockFetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/rooms'))
      return Response.json({
        rooms: [
          {
            id: 'room',
            name: 'Kitchen',
            room_type: 'kitchen',
            size_sqm_at_post: 3.5,
          },
        ],
      });
    if (url === '/api/csrf') return Response.json({ token: 'current' });
    if (url === pricing)
      return Response.json({ error: 'CSRF token mismatch' }, { status: 403 });
    return Response.json({ success: true });
  });
});
afterEach(() => vi.unstubAllGlobals());

it('starts without errors and does not submit an empty form', async () => {
  open();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Posted by Taylor')).toBeTruthy();
  press('Submit Bid');
  await waitFor(() =>
    expect(screen.getByLabelText('Subtotal before VAT (£)')).toHaveFocus()
  );
  expect(posts(bid)).toHaveLength(0);
});

it('checks a fresh token for pricing and keeps the draft if verification fails', async () => {
  mockFetch.mockResolvedValueOnce(Response.json({ token: 'previous' }));
  await getCsrfToken();
  open();
  fill('Subtotal before VAT (£)', '100');
  complete();
  press('AI pricing help');
  expect(await screen.findByText(/couldn’t verify/)).toBeTruthy();
  expect(posts(pricing)).toHaveLength(1);
  expect(posts(pricing)[0][1].headers['X-CSRF-Token']).toBe('current');
  expect(JSON.parse(posts(pricing)[0][1].body).proposedPrice).toBe(120);
  expect(screen.queryByText(/csrf/i)).toBeNull();
  expect(screen.getByLabelText('Your proposal')).toHaveValue(proposal);
  expect(posts(bid)).toHaveLength(0);
});

it('applies a recommended customer total once, then sends only the active simple draft', async () => {
  open();
  await screen.findByText(/Rooms in scope/);
  mockFetch
    .mockResolvedValueOnce(Response.json({ token: 'fresh' }))
    .mockResolvedValueOnce(
      Response.json({
        suggestion: {
          priceRange: { min: 80, recommended: 120, max: 150 },
          marketData: {
            averageBid: 90,
            medianBid: 95,
            rangeMin: 60,
            rangeMax: 200,
          },
          confidenceScore: 80,
          competitivenessLevel: 'competitive',
          winProbability: 50,
          reasoning: 'Local sample',
        },
      })
    );
  press('AI pricing help');
  fireEvent.click(await screen.findByText('Use £120.00'));
  expect(screen.getByLabelText('Subtotal before VAT (£)')).toHaveValue(
    '100.00'
  );
  press('Itemised');
  fill('Description', 'Kit');
  fill('Unit price (£)', '19.90');
  press('Simple');
  complete();
  press('Submit Bid');
  await waitFor(() => expect(push).toHaveBeenCalledWith('/contractor/bid'));
  expect(posts(bid)).toHaveLength(1);
  const body = JSON.parse(posts(bid)[0][1].body);
  expect(body).toMatchObject({ subtotal: 100, taxAmount: 20, bidAmount: 120 });
  expect(body.lineItems).toBeUndefined();
});

it('retains room, item type and area, and sends rounded pennies even after a switch', async () => {
  open();
  press('Itemised');
  await screen.findByLabelText('Bill by');
  fill('Description', 'Flooring');
  fill('Cost type', 'material');
  fill('Room (optional)', 'room');
  fill('Bill by', 'sqm');
  expect(screen.getByLabelText('Area (m²)')).toHaveValue(3.5);
  fill('Price (£/m²)', '2.35');
  press('Simple');
  fill('Subtotal before VAT (£)', '55');
  press('Itemised');
  complete();
  press('Submit Bid');
  await waitFor(() => expect(posts(bid)).toHaveLength(1));
  expect(JSON.parse(posts(bid)[0][1].body)).toMatchObject({
    lineItems: [
      {
        unit: 'sqm',
        room_id: 'room',
        type: 'material',
        quantity: 3.5,
        total: 8.23,
      },
    ],
    subtotal: 8.23,
    taxAmount: 1.65,
    bidAmount: 9.88,
  });
});

it('keeps the draft and never repeats a submission after an uncertain response', async () => {
  open();
  await screen.findByText(/Rooms in scope/);
  complete();
  fill('Subtotal before VAT (£)', '75');
  mockFetch
    .mockResolvedValueOnce(Response.json({ token: 'rotated' }))
    .mockRejectedValueOnce(new Error('network'));
  press('Submit Bid');
  await screen.findByText(/Check your bid history/);
  expect(posts(bid)).toHaveLength(1);
  expect(posts(bid)[0][1].headers['X-CSRF-Token']).toBe('rotated');
  expect(screen.getByLabelText('Your proposal')).toHaveValue(proposal);
  expect(push).not.toHaveBeenCalled();
});
