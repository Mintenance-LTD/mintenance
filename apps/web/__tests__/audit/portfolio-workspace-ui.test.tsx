import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PortfolioWorkspace } from '@/app/portfolio/portfolio-workspace';

vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({
    user: { role: 'homeowner', postcode: 'M1 1AE', first_name: 'Alex' },
  }),
}));

vi.mock('@/app/dashboard/components/mint-editorial/MintEditorialShell', () => ({
  MintEditorialShell: ({
    role,
    postcode,
    children,
  }: {
    role: string;
    postcode?: string;
    children: React.ReactNode;
  }) => (
    <>
      <aside>{[role, postcode].filter(Boolean).join(' · ')}</aside>
      {children}
    </>
  ),
}));

vi.mock('@/lib/csrf-client', () => ({
  getCsrfHeaders: vi.fn(async () => ({ 'X-CSRF-Token': 'test-csrf' })),
}));

vi.mock('@/app/portfolio/portfolio-inbox-client', () => ({
  PortfolioInboxClient: ({
    workspaceId,
    workspaceRole,
  }: {
    workspaceId: string;
    workspaceRole: string;
  }) => (
    <p>
      Inbox for {workspaceId} as {workspaceRole}
    </p>
  ),
}));

const user = {
  id: 'test-actor',
  name: 'Test agency user',
  email: 'actor@example.test',
};
const reply = (body: unknown) => Promise.resolve(Response.json(body));

afterEach(() => vi.unstubAllGlobals());

it('uses the verified role in the inbox and sidebar when switching workspaces', async () => {
  const previous = document.documentElement.dataset.theme;
  document.documentElement.dataset.theme = 'mint-editorial';
  try {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        reply({
          workspaces: [
            { id: 'one', name: 'Willow', role: 'owner' },
            { id: 'two', name: 'Brook', role: 'maintenance_coordinator' },
            { id: 'three', name: 'Elm', role: 'manager' },
          ],
          unlinkedProperties: [],
          canSetUp: false,
        })
      )
    );
    render(<PortfolioWorkspace user={user} showDashboardShell />);
    const picker = await screen.findByLabelText('Workspace');
    const card = screen.getByRole('complementary');
    expect(card.textContent).toBe('Property management');
    for (const [value, label] of [
      ['one', 'Agency owner'],
      ['two', 'Maintenance coordinator'],
      ['three', 'Agency manager'],
    ]) {
      fireEvent.change(picker, { target: { value } });
      expect(card.textContent).toBe(label);
      expect(screen.getAllByText(label)).toHaveLength(2);
    }
    expect(screen.queryByText(/M1 1AE|Homeowner/)).toBeNull();
  } finally {
    if (previous === undefined) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = previous;
  }
});

it('shows a separate access requirement without displaying an empty ticket workspace', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      reply({ workspaces: [], unlinkedProperties: [], canSetUp: false })
    )
  );
  render(<PortfolioWorkspace user={user} />);
  expect(await screen.findByText(/ask the agency owner/i)).toBeTruthy();
  expect(screen.queryByText(/Inbox for/)).toBeNull();
});

it('allows an owner to add a coordinator explicitly, defaulting to no permission change', async () => {
  const fetchMock = vi
    .fn(() =>
      reply({
        workspaces: [{ id: 'agency-id', name: 'Test agency', role: 'owner' }],
        unlinkedProperties: [],
        canSetUp: true,
      })
    )
    .mockImplementationOnce(() =>
      reply({
        workspaces: [{ id: 'agency-id', name: 'Test agency', role: 'owner' }],
        unlinkedProperties: [],
        canSetUp: true,
      })
    )
    .mockImplementationOnce(() => reply({ added: true }));
  vi.stubGlobal('fetch', fetchMock);
  render(<PortfolioWorkspace user={user} />);
  const email = await screen.findByLabelText('Teammate email');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fireEvent.change(email, { target: { value: 'teammate@example.test' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Add maintenance coordinator' })
  );
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/organizations/agency-id/invite',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          email: 'teammate@example.test',
          role: 'maintenance_coordinator',
        }),
      })
    )
  );
  expect(await screen.findByText(/teammate added/i)).toBeTruthy();
});

it('selects the coordinator’s workspace without showing the owner invite form', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      reply({
        workspaces: [
          {
            id: 'agency-id',
            name: 'Test agency',
            role: 'maintenance_coordinator',
          },
        ],
        unlinkedProperties: [],
        canSetUp: false,
      })
    )
  );
  render(<PortfolioWorkspace user={user} />);
  expect(
    await screen.findByText('Inbox for agency-id as maintenance_coordinator')
  ).toBeTruthy();
  expect(screen.queryByLabelText('Teammate email')).toBeNull();
});

it('switches between explicit memberships rather than mixing workspaces', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      reply({
        workspaces: [
          {
            id: 'first',
            name: 'First workspace',
            role: 'maintenance_coordinator',
          },
          {
            id: 'second',
            name: 'Second workspace',
            role: 'maintenance_coordinator',
          },
        ],
        unlinkedProperties: [],
        canSetUp: false,
      })
    )
  );
  render(<PortfolioWorkspace user={user} />);
  const selector = await screen.findByLabelText('Workspace');
  expect(selector).toHaveValue('');
  expect(screen.queryByText(/Inbox for/)).toBeNull();
  fireEvent.change(selector, { target: { value: 'first' } });
  expect(
    await screen.findByText('Inbox for first as maintenance_coordinator')
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Workspace'), {
    target: { value: 'second' },
  });
  expect(
    await screen.findByText('Inbox for second as maintenance_coordinator')
  ).toBeTruthy();
  expect(
    screen.queryByText('Inbox for first as maintenance_coordinator')
  ).toBeNull();
});

it('guides an owner through creating a workspace without confusing them with invite-only access', async () => {
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() =>
      reply({
        workspaces: [],
        unlinkedProperties: [
          { id: 'p1', property_name: 'Oak House', address: null },
        ],
        canSetUp: true,
      })
    )
    .mockImplementationOnce(() => reply({ orgId: 'new-agency' }))
    .mockImplementationOnce(() =>
      reply({
        workspaces: [{ id: 'new-agency', name: 'Oak Lettings', role: 'owner' }],
        unlinkedProperties: [],
        canSetUp: true,
      })
    );
  vi.stubGlobal('fetch', fetcher);
  render(<PortfolioWorkspace user={user} />);
  const button = await screen.findByRole('button', {
    name: 'Create workspace',
  });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText('New workspace name'), {
    target: { value: '  Oak Lettings  ' },
  });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Property to add'), {
    target: { value: 'p1' },
  });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  await screen.findByText('Inbox for new-agency as owner');
  expect(fetcher.mock.calls[1][1]).toMatchObject({
    method: 'POST',
    headers: expect.objectContaining({ 'X-CSRF-Token': 'test-csrf' }),
    body: JSON.stringify({
      propertyId: 'p1',
      workspace: { action: 'create', name: 'Oak Lettings' },
    }),
  });
});

it('shows a next step when an eligible owner has no property to link', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      reply({
        workspaces: [],
        unlinkedProperties: [],
        canSetUp: true,
      })
    )
  );
  render(<PortfolioWorkspace user={user} />);
  expect(
    await screen.findByRole('link', { name: 'Add a property' })
  ).toHaveAttribute('href', '/properties/add');
  expect(screen.queryByRole('button', { name: 'Create workspace' })).toBeNull();
});

it('offers a retry for a transient access error without asking the user to upgrade', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: 'Temporarily unavailable' }, { status: 503 })
    )
    .mockImplementationOnce(() =>
      reply({ workspaces: [], unlinkedProperties: [], canSetUp: false })
    );
  vi.stubGlobal('fetch', fetcher);
  render(<PortfolioWorkspace user={user} />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Temporarily unavailable'
  );
  expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/ask the agency owner/i)).toBeTruthy();
});

it('opens CRM directly without loading tickets and switches only between member workspaces', async () => {
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/portfolio/workspace')
      return Response.json({
        workspaces: [
          { id: 'first', name: 'First agency', role: 'owner' },
          {
            id: 'second',
            name: 'Second agency',
            role: 'maintenance_coordinator',
          },
        ],
        unlinkedProperties: [],
        canSetUp: true,
      });
    if (url === '/api/organizations/second/agency-landlords')
      return Response.json({
        landlords: [],
        staff: [],
        properties: [],
        canEdit: false,
      });
    if (url === '/api/organizations/first/agency-landlords')
      return Response.json({
        landlords: [
          {
            id: 'first-landlord',
            displayName: 'TEST ONLY First landlord',
            propertyIds: [],
            approvalLimitPence: 15000,
            primaryManagerId: null,
            backupManagerId: null,
            revision: 1,
          },
        ],
        staff: [],
        properties: [],
        canEdit: true,
      });
    throw new Error('Unexpected request ' + url);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<PortfolioWorkspace user={user} targetOrgId='second' crm />);
  expect(screen.getByRole('heading', { name: 'Agency CRM' })).toBeTruthy();
  expect(
    await screen.findByText('No landlords have been added yet.')
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add landlord' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Open landlord directory' })
  ).toBeNull();
  expect(screen.queryByText(/Inbox for/)).toBeNull();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    '/api/portfolio/workspace',
    '/api/organizations/second/agency-landlords',
  ]);
  fireEvent.change(screen.getByLabelText('Workspace'), {
    target: { value: 'first' },
  });
  expect(await screen.findByText('TEST ONLY First landlord')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Add landlord' })).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Portfolio Inbox' }).getAttribute('href')
  ).toBe('/portfolio?orgId=first');
});

it('does not fetch CRM for a workspace role without directory access', async () => {
  const fetcher = vi.fn(() =>
    reply({
      workspaces: [
        { id: 'viewer-org', name: 'View only agency', role: 'viewer' },
      ],
      unlinkedProperties: [],
      canSetUp: false,
    })
  );
  vi.stubGlobal('fetch', fetcher);
  render(<PortfolioWorkspace user={user} crm />);
  expect(await screen.findByText(/role does not include access/i)).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('creates a separate workspace for an eligible coordinator without granting owner controls in the current one', async () => {
  const current = {
    id: 'staff',
    name: 'Staff workspace',
    role: 'maintenance_coordinator',
  };
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() =>
      reply({
        workspaces: [current],
        unlinkedProperties: [{ id: 'p1', property_name: 'Oak House' }],
        canSetUp: true,
      })
    )
    .mockImplementationOnce(() => reply({ orgId: 'owned' }))
    .mockImplementationOnce(() =>
      reply({
        workspaces: [
          current,
          { id: 'owned', name: 'Oak Lettings', role: 'owner' },
        ],
        unlinkedProperties: [],
        canSetUp: true,
      })
    );
  vi.stubGlobal('fetch', fetcher);
  render(<PortfolioWorkspace user={user} />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Set up a separate workspace' })
  );
  expect(screen.queryByLabelText('Teammate email')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Add property to workspace' })
  ).toBeNull();
  fireEvent.change(screen.getByLabelText('New workspace name'), {
    target: { value: 'Oak Lettings' },
  });
  fireEvent.change(screen.getByLabelText('Property to add'), {
    target: { value: 'p1' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
  expect(await screen.findByText('Inbox for owned as owner')).toBeTruthy();
  expect(fetcher.mock.calls[1][1]).toMatchObject({
    method: 'POST',
    body: JSON.stringify({
      propertyId: 'p1',
      workspace: { action: 'create', name: 'Oak Lettings' },
    }),
  });
});

it.each([false, true])(
  'directs a lapsed staff member to the agency owner in the inbox and CRM (CRM %s)',
  async (crm) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { message: 'Upgrade your personal plan' },
          { status: 402 }
        )
      )
    );
    render(<PortfolioWorkspace user={user} targetOrgId='old' crm={crm} />);
    expect(await screen.findByText('Workspace unavailable')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /ask the agency owner/i
    );
    expect(screen.queryByText('Upgrade your personal plan')).toBeNull();
    expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Open agency dashboard' })
    ).toHaveAttribute('href', '/agency?orgId=old');
  }
);

it('does not silently switch a stale ticket deep link to another active workspace', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      reply({
        workspaces: [{ id: 'other', name: 'Other team', role: 'owner' }],
        unlinkedProperties: [],
        canSetUp: true,
      })
    )
  );
  render(
    <PortfolioWorkspace
      user={user}
      targetOrgId='removed'
      targetTicketId='ticket'
    />
  );
  expect(await screen.findByText('Workspace unavailable')).toBeVisible();
  expect(screen.queryByText(/Inbox for/)).toBeNull();
});

it('requires an agency choice before offering owner controls from an unscoped mobile link', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      reply({
        workspaces: [
          { id: 'one', name: 'North Lettings', role: 'owner' },
          { id: 'two', name: 'South Lettings', role: 'owner' },
        ],
        unlinkedProperties: [],
        canSetUp: true,
      })
    )
  );
  render(<PortfolioWorkspace user={user} />);
  const selector = await screen.findByLabelText('Workspace');
  expect(selector).toHaveValue('');
  expect(screen.queryByLabelText('Teammate email')).toBeNull();
  expect(screen.queryByText('Set up your workspace')).toBeNull();
  expect(screen.queryByText(/Inbox for/)).toBeNull();
  fireEvent.change(selector, { target: { value: 'two' } });
  expect(await screen.findByText('Inbox for two as owner')).toBeVisible();
  expect(screen.getByLabelText('Teammate email')).toBeTruthy();
});
