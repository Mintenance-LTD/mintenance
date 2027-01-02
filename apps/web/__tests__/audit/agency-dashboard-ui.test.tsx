import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { AgencyDashboard } from '@/app/agency/AgencyDashboard';

const { post, view } = vi.hoisted(() => ({ post: vi.fn(), view: vi.fn() }));
vi.mock('@/lib/csrf-client', () => ({ fetchWithCsrf: post }));
vi.mock('@/hooks/usePropertyView', () => ({
  usePropertyView: () => ({
    accountId: 'me',
    ready: true,
    view: 'agency',
    setView: view,
  }),
}));

let workspaces: {
  id: string;
  name: string;
  role: string;
  isBillingOwner: boolean;
}[];
let canSetUp: boolean;
let lapsed: boolean;
let mismatch: boolean;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const staff = {
  id: 'a',
  name: 'Agency A',
  role: 'maintenance_coordinator',
  isBillingOwner: false,
};
const owner = {
  id: 'b',
  name: 'Agency B',
  role: 'owner',
  isBillingOwner: true,
};

function open(preferred?: string) {
  render(
    <AgencyDashboard
      userId='me'
      preferred={preferred}
      intent={{ name: 'Example Estates', portfolioSize: 15 }}
    />
  );
}
beforeEach(() => {
  workspaces = [];
  canSetUp = false;
  lapsed = false;
  mismatch = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path === '/api/portfolio/workspace')
        return canSetUp || workspaces.length
          ? json({
              canSetUp,
              workspaces,
              unlinkedProperties: canSetUp
                ? [
                    {
                      id: 'p',
                      property_name: 'Flat 1',
                      address: 'Example Street',
                    },
                  ]
                : [],
            })
          : json({ requiresSubscription: true }, 402);
      if (path === '/api/user/organizations')
        return json({
          organizations: lapsed
            ? [
                {
                  id: staff.id,
                  myRole: staff.role,
                  organization_type: 'agency',
                  isBillingOwner: false,
                },
              ]
            : [],
        });
      if (path.startsWith('/api/portfolio/dashboard?orgId=')) {
        const id = path.split('=')[1];
        return json({
          orgId: mismatch ? 'other' : id,
          properties: 5,
          team: 2,
          open: 1,
          overdue: 0,
          urgent: 1,
          latest: [
            {
              id: 'ticket',
              title: 'Repair ' + id,
              status: 'open',
              priority: 'urgent',
              sla_due_at: null,
            },
          ],
        });
      }
      if (path === '/api/organizations/b/members')
        return json({
          orgId: 'b',
          members: [{ user_id: 'me', org_role: 'owner', profile: null }],
          pendingInvitations: [],
        });
      throw new Error('Unexpected request');
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  window.history.replaceState({}, '', '/');
});
describe('dedicated agency dashboard', () => {
  it('keeps prospective buyers in setup until the server confirms coverage', async () => {
    open();
    expect(await screen.findByText('Example Estates')).toBeVisible();
    expect(screen.getByText('Review Agency pricing')).toHaveAttribute(
      'href',
      '/pricing#plan-agency'
    );
    expect(screen.queryByText('Create agency workspace')).toBeNull();
    expect(screen.queryByText('Repair queue')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });
  it('requires an explicit property and links only the chosen property, without starting checkout', async () => {
    canSetUp = true;
    open();
    const create = await screen.findByText('Create agency workspace');
    expect(create).toBeDisabled();
    expect(screen.getByLabelText('Agency name')).toHaveValue('Example Estates');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'p' } });
    post.mockImplementationOnce(async () => {
      workspaces = [owner];
      return json({ orgId: 'b' });
    });
    fireEvent.click(create);
    expect(await screen.findByText('Agency B')).toBeVisible();
    expect(await screen.findByText('Manage subscription')).toBeVisible();
    expect(post).toHaveBeenCalledTimes(1);
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({
      workspace: { action: 'create', name: 'Example Estates' },
      propertyId: 'p',
    });
    expect(screen.getByText('Repair b').closest('a')).toHaveAttribute(
      'href',
      '/portfolio?orgId=b&ticketId=ticket'
    );
    expect(await screen.findByText('Send invitation')).toBeEnabled();
  });
  it('switches organization and clears the previous ticket and owner controls', async () => {
    canSetUp = true;
    workspaces = [owner, staff];
    open();
    await screen.findByText('Repair b');
    fireEvent.change(screen.getByLabelText('Agency workspace'), {
      target: { value: 'a' },
    });
    expect(await screen.findByText('Repair a')).toBeVisible();
    expect(screen.queryByText('Repair b')).toBeNull();
    expect(screen.queryByText('Send invitation')).toBeNull();
    expect(screen.queryByText('Manage subscription')).toBeNull();
    expect(screen.getByText('Open repair inbox')).toHaveAttribute(
      'href',
      '/portfolio?orgId=a'
    );
    expect(screen.getByText('Landlord contacts')).toHaveAttribute(
      'href',
      '/portfolio?orgId=a&view=crm'
    );
    fireEvent.click(screen.getByText('My home'));
    await waitFor(() => expect(view).toHaveBeenCalledWith('home'));
  });
  it('refuses to show an alternate workspace after a request for a revoked one', async () => {
    workspaces = [owner];
    open('removed');
    await screen.findByText('Workspace unavailable');
    expect(screen.queryByText('Repair b')).toBeNull();
    expect(screen.queryByText('Review Agency pricing')).toBeNull();
  });
  it('directs staff to the owner after a lapse without offering personal checkout', async () => {
    lapsed = true;
    open();
    expect(await screen.findByText(/Ask the agency owner/)).toBeVisible();
    expect(screen.queryByText('Review Agency pricing')).toBeNull();
    expect(screen.queryByText('Manage subscription')).toBeNull();
  });
  it('does not render a dashboard if the server responds with a different org id', async () => {
    workspaces = [staff];
    mismatch = true;
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'couldn’t be loaded'
    );
    expect(screen.queryByText('Repair a')).toBeNull();
  });
});
