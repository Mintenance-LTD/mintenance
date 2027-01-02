import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { PortfolioInboxClient } from '@/app/portfolio/portfolio-inbox-client';

const fetcher = vi.fn();
vi.mock('@/lib/csrf-client', () => ({
  getCsrfHeaders: async () => ({ 'x-csrf-token': 'test' }),
}));
const user = { id: 'user', name: 'Test User', email: 'test@example.test' };
const ticket = (id: string, status = 'open') => ({
  id,
  org_id: 'agency',
  title: id,
  description: `${id} detail`,
  status,
  priority: 'medium',
  category: 'general',
  created_at: '2026-01-01T00:00:00Z',
});
const response = (data: unknown) => ({ ok: true, json: async () => data });
beforeEach(() => {
  vi.stubGlobal('fetch', fetcher);
  fetcher.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function setup(detail?: (id: string) => unknown) {
  fetcher.mockImplementation((url: string) => {
    if (url === '/api/portfolio/access')
      return Promise.resolve(response({ allowed: true }));
    if (url === '/api/portfolio/properties?orgId=agency')
      return Promise.resolve(response({ properties: [] }));
    if (url.includes('?'))
      return Promise.resolve(
        response({
          orgId: 'org',
          tickets: url.includes('status=closed')
            ? [ticket('Closed job', 'closed')]
            : [ticket('First job'), ticket('Second job')],
        })
      );
    const id = url.split('/').pop()!;
    return (
      detail?.(id) ||
      Promise.resolve(response({ ticket: ticket(id), updates: [] }))
    );
  });
}
it('refetches the server list when filtering, including tickets outside the initial page', async () => {
  setup();
  render(
    <PortfolioInboxClient
      workspaceId='agency'
      workspaceRole='owner'
      user={user}
    />
  );
  await screen.findByRole('button', { name: /First job/ });
  fireEvent.change(screen.getByLabelText('Status filter'), {
    target: { value: 'closed' },
  });
  await screen.findByRole('button', { name: /Closed job/ });
  expect(fetcher).toHaveBeenCalledWith(
    '/api/portfolio/tickets?limit=50&orgId=agency&status=closed',
    expect.anything()
  );
});
it('returns from a repair link to the coordinator’s filtered phone inbox', async () => {
  setup();
  render(
    <PortfolioInboxClient
      workspaceId='agency'
      workspaceRole='maintenance_coordinator'
      user={user}
      initialTicketId='First job'
    />
  );
  await screen.findByText('First job detail');
  const filter = screen.getByLabelText('Assignee filter');
  const list = filter.closest('section');
  expect(list).toHaveClass('hidden');
  fireEvent.click(screen.getByRole('button', { name: /Back to tickets/ }));
  expect(list).not.toHaveClass('hidden');
  fireEvent.change(filter, { target: { value: 'mine' } });
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      '/api/portfolio/tickets?limit=50&orgId=agency&assignee=mine',
      expect.anything()
    )
  );
  fireEvent.click(await screen.findByRole('button', { name: /First job/ }));
  expect(list).toHaveClass('hidden');
  fireEvent.click(screen.getByRole('button', { name: /Back to tickets/ }));
  expect(filter).toHaveValue('mine');
});

it('ignores late detail from the previously selected ticket', async () => {
  let finish!: (value: unknown) => void;
  setup((id) =>
    id === 'First job'
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : undefined
  );
  render(
    <PortfolioInboxClient
      workspaceId='agency'
      workspaceRole='owner'
      user={user}
    />
  );
  fireEvent.click(await screen.findByRole('button', { name: /Second job/ }));
  await screen.findByText('Second job detail');
  await act(async () => {
    finish(response({ ticket: ticket('First job'), updates: [] }));
  });
  expect(screen.queryByText('First job detail')).not.toBeInTheDocument();
  expect(screen.getByText('Second job detail')).toBeInTheDocument();
});
it('checks access again and clears private data when the account changes', async () => {
  setup();
  const view = render(
    <PortfolioInboxClient
      workspaceId='agency'
      workspaceRole='owner'
      user={user}
    />
  );
  await screen.findByText('First job detail');
  fetcher.mockResolvedValue(response({ allowed: false }));
  view.rerender(
    <PortfolioInboxClient
      workspaceId='agency'
      workspaceRole='owner'
      user={{ ...user, id: 'other' }}
    />
  );
  await screen.findByText('Portfolio Mode Locked');
  expect(screen.queryByText('First job detail')).not.toBeInTheDocument();
  await waitFor(() =>
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/portfolio/access')
    ).toHaveLength(2)
  );
});
it('opens an exact assessment task outside the inbox page and offers its authorised source', async () => {
  setup((id) =>
    id === 'older-task'
      ? Promise.resolve(
          response({
            ticket: ticket(id),
            updates: [],
            assessmentSource: {
              id: 'source',
              href: '/building-assessments/source',
            },
          })
        )
      : undefined
  );
  render(
    <PortfolioInboxClient
      workspaceId='agency'
      workspaceRole='owner'
      user={user}
      initialTicketId='older-task'
    />
  );
  await screen.findByText('older-task detail');
  expect(
    screen.getByRole('link', { name: 'Open source assessment' })
  ).toHaveAttribute('href', '/building-assessments/source');
  expect(screen.queryByText('First job detail')).not.toBeInTheDocument();
});

function setupAssignment(initial: string | null, conflict = false) {
  const staff = [
    { id: user.id, name: 'Taylor Agent', role: 'owner' },
    { id: 'manager', name: 'Alex Taylor', role: 'manager' },
  ];
  let assigned_to = initial;
  const repair = () => ({ ...ticket('Repair'), assigned_to });
  fetcher.mockImplementation(async (url: string, options: RequestInit) => {
    if (url.endsWith('/access')) return response({ allowed: true });
    if (url.includes('/properties?')) return response({ properties: [] });
    if (url.includes('/tickets?'))
      return response({ orgId: 'agency', tickets: [repair()], staff });
    if (options.method === 'PATCH') {
      if (conflict) {
        assigned_to = 'manager';
        return {
          ...response({
            message: 'Assignment changed. Reload this ticket before saving.',
          }),
          ok: false,
          status: 409,
        };
      }
      assigned_to = JSON.parse(String(options.body)).assignedTo;
    }
    return response({
      ticket: repair(),
      staff,
      updates: [],
      sourceReportUrl:
        '/maintenance/reports/11111111-1111-4111-8111-111111111111',
    });
  });
  render(
    <PortfolioInboxClient
      workspaceId='agency'
      workspaceRole='owner'
      user={user}
    />
  );
}

it('filters by a member on the server and shows the same assignment on the list and detail', async () => {
  setupAssignment('manager');
  await screen.findByText('Assignee: Alex Taylor');
  expect(
    screen.getByRole('button', { name: /Repair.*Alex Taylor/ })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Open tenant report' })
  ).toHaveAttribute(
    'href',
    '/maintenance/reports/11111111-1111-4111-8111-111111111111'
  );
  fireEvent.change(screen.getByLabelText('Assignee filter'), {
    target: { value: 'manager' },
  });
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      '/api/portfolio/tickets?limit=50&orgId=agency&assignee=manager',
      expect.anything()
    )
  );
});

it.each([
  [null, 'manager', 'Alex Taylor'],
  ['manager', null, 'Unassigned'],
  ['left-team', 'user', 'Taylor Agent'],
] as const)(
  'saves just the changed assignment from %s to %s',
  async (from, to, label) => {
    setupAssignment(from);
    const select = await screen.findByLabelText('Assign to');
    fireEvent.change(select, { target: { value: to ?? '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update Ticket' }));
    await screen.findByText('Assignee: ' + label);
    const writes = fetcher.mock.calls.filter(
      ([, options]) => options?.method === 'PATCH'
    );
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe('/api/portfolio/tickets/Repair');
    expect(JSON.parse(writes[0][1].body)).toEqual({
      assignedTo: to,
      expectedAssignedTo: from,
    });
  }
);
it('makes a conflicting edit visible and reloads the actual assignment', async () => {
  setupAssignment(null, true);
  fireEvent.change(await screen.findByLabelText('Assign to'), {
    target: { value: 'user' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Update Ticket' }));
  await screen.findByText(/Assignment changed/);
  fireEvent.click(screen.getByRole('button', { name: 'Reload ticket' }));
  await screen.findByText('Assignee: Alex Taylor');
  expect(
    fetcher.mock.calls.filter(([, options]) => options?.method === 'PATCH')
  ).toHaveLength(1);
});
