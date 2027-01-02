'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { ArrowLeft, Inbox, Plus, RotateCw } from 'lucide-react';
import { PortfolioWorkOrder } from './portfolio-work-order';
import type { TicketStaff } from '@/lib/services/portfolio/ticket-staff';

type TicketStatus =
  'open' | 'triaged' | 'in_progress' | 'blocked' | 'resolved' | 'closed';
type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';

interface PortfolioInboxClientProps {
  workspaceId: string;
  workspaceRole: string;
  initialTicketId?: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
}

interface PortfolioAccessResponse {
  allowed: boolean;
  requiresSubscription: boolean;
  subscriptionStatus: string;
  message: string | null;
  upgradeUrl: string;
}

interface PortfolioProperty {
  id: string;
  property_name: string | null;
  address: string | null;
  property_type?: string | null;
}

interface TicketSummary {
  id: string;
  org_id: string;
  property_id: string;
  unit_id: string | null;
  title: string;
  description: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  assigned_to: string | null;
  reported_by: string;
  sla_due_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

interface TicketUpdate {
  id: string;
  author_id: string;
  update_type: 'comment' | 'status_change' | 'assignment' | 'resolution';
  body: string;
  visibility: 'internal' | 'tenant_visible';
  created_at: string;
}

interface TicketDetailResponse {
  ticket: TicketSummary;
  staff?: TicketStaff[];
  sourceReportUrl?: string | null;
  updates: TicketUpdate[];
  assessmentSource?: { id: string; href: string };
}

const STATUS_OPTIONS: TicketStatus[] = [
  'open',
  'triaged',
  'in_progress',
  'blocked',
  'resolved',
  'closed',
];
const PRIORITY_OPTIONS: TicketPriority[] = ['low', 'medium', 'high', 'urgent'];

function assignmentLabel(staff: TicketStaff[], id: string | null) {
  if (!id) return 'Unassigned';
  return staff.find((member) => member.id === id)?.name ?? 'Needs reassignment';
}

const toLabel = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());

export function PortfolioInboxClient(props: PortfolioInboxClientProps) {
  return (
    <PortfolioInbox key={`${props.user.id}:${props.workspaceId}`} {...props} />
  );
}

function PortfolioInbox({
  user,
  workspaceId,
  workspaceRole,
  initialTicketId,
}: PortfolioInboxClientProps) {
  const canManage = ['owner', 'manager', 'maintenance_coordinator'].includes(
    workspaceRole
  );
  const pendingRequests = useRef({ tickets: 0, properties: 0, detail: 0 });
  const [mobileView, setMobileView] = useState<'inbox' | 'detail' | 'create'>(
    initialTicketId ? 'detail' : 'inbox'
  );
  const [access, setAccess] = useState<PortfolioAccessResponse | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [staff, setStaff] = useState<TicketStaff[]>([]);
  const [detailStaff, setDetailStaff] = useState<TicketStaff[]>([]);
  const [assignedTo, setAssignedTo] = useState('');
  const [sourceReportUrl, setSourceReportUrl] = useState<string | null>(null);

  const [properties, setProperties] = useState<PortfolioProperty[]>([]);
  const [propertiesLoading, setPropertiesLoading] = useState(false);

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(
    initialTicketId ?? null
  );
  const [assessmentSource, setAssessmentSource] =
    useState<TicketDetailResponse['assessmentSource']>();
  const [selectedTicket, setSelectedTicket] = useState<TicketSummary | null>(
    null
  );
  const [ticketUpdates, setTicketUpdates] = useState<TicketUpdate[]>([]);
  const [ticketLoading, setTicketLoading] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);

  const [updatingTicket, setUpdatingTicket] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<TicketStatus>('open');
  const [updatePriority, setUpdatePriority] =
    useState<TicketPriority>('medium');
  const [resolutionNote, setResolutionNote] = useState('');

  const [creatingTicket, setCreatingTicket] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPropertyId, setNewPropertyId] = useState('');
  const [newCategory, setNewCategory] = useState('general');
  const [newPriority, setNewPriority] = useState<TicketPriority>('medium');

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'all') {
      return tickets;
    }
    return tickets.filter((ticket) => ticket.status === statusFilter);
  }, [tickets, statusFilter]);

  useEffect(() => {
    let mounted = true;

    const loadAccess = async () => {
      setAccessLoading(true);
      setAccessError(null);

      try {
        const response = await fetch('/api/portfolio/access', {
          cache: 'no-store',
        });
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data?.error || 'Failed to verify portfolio access');
        }

        if (!mounted) return;
        setAccess(data as PortfolioAccessResponse);
      } catch (error) {
        if (!mounted) return;
        setAccessError(
          error instanceof Error
            ? error.message
            : 'Failed to verify portfolio access'
        );
      } finally {
        if (mounted) setAccessLoading(false);
      }
    };

    loadAccess();
    return () => {
      mounted = false;
    };
  }, []);

  const loadTickets = useCallback(async () => {
    const request = ++pendingRequests.current.tickets;
    setTicketsLoading(true);
    setTicketsError(null);
    setCreateSuccess(null);

    try {
      const params = new URLSearchParams();
      params.set('limit', '50');
      params.set('orgId', workspaceId);
      if (statusFilter !== 'all') {
        params.set('status', statusFilter);
      }
      if (assigneeFilter !== 'all') params.set('assignee', assigneeFilter);

      const response = await fetch(
        `/api/portfolio/tickets?${params.toString()}`,
        { cache: 'no-store' }
      );
      const data = await response.json();
      if (request !== pendingRequests.current.tickets) return;

      if (!response.ok) {
        throw new Error(
          data?.message || data?.error || 'Failed to load tickets'
        );
      }

      const ticketItems = (data?.tickets || []) as TicketSummary[];
      if (ticketItems.some((ticket) => ticket.org_id !== workspaceId))
        throw new Error('These tickets do not belong to this workspace.');
      setStaff(data.staff ?? []);
      setTickets(ticketItems);

      setSelectedTicketId((current) =>
        (current &&
          current === initialTicketId &&
          statusFilter === 'all' &&
          assigneeFilter === 'all') ||
        ticketItems.some((ticket) => ticket.id === current)
          ? current
          : ticketItems[0]?.id || null
      );
    } catch (error) {
      if (request !== pendingRequests.current.tickets) return;
      setTickets([]);
      setStaff([]);
      setSelectedTicketId(null);
      setTicketsError(
        error instanceof Error ? error.message : 'Failed to load tickets'
      );
    } finally {
      if (request === pendingRequests.current.tickets) setTicketsLoading(false);
    }
  }, [statusFilter, assigneeFilter, workspaceId, initialTicketId]);

  const loadProperties = useCallback(async () => {
    const request = ++pendingRequests.current.properties;
    setPropertiesLoading(true);
    try {
      const response = await fetch(
        `/api/portfolio/properties?orgId=${encodeURIComponent(workspaceId)}`,
        {
          cache: 'no-store',
        }
      );
      const data = await response.json();
      if (request !== pendingRequests.current.properties) return;
      if (!response.ok) {
        throw new Error(
          data?.message || data?.error || 'Failed to load properties'
        );
      }
      setProperties((data?.properties || []) as PortfolioProperty[]);
    } catch {
      if (request === pendingRequests.current.properties) setProperties([]);
    } finally {
      if (request === pendingRequests.current.properties)
        setPropertiesLoading(false);
    }
  }, [workspaceId]);

  const loadTicketDetail = useCallback(
    async (ticketId: string) => {
      const request = ++pendingRequests.current.detail;
      setTicketLoading(true);
      setTicketError(null);
      setSelectedTicket(null);
      setAssessmentSource(undefined);
      setTicketUpdates([]);

      try {
        const response = await fetch(`/api/portfolio/tickets/${ticketId}`, {
          cache: 'no-store',
        });
        const data = (await response.json()) as TicketDetailResponse & {
          error?: string;
          message?: string;
        };
        if (request !== pendingRequests.current.detail) return;

        if (!response.ok) {
          throw new Error(
            data?.message || data?.error || 'Failed to load ticket detail'
          );
        }

        if (data.ticket.org_id !== workspaceId || data.ticket.id !== ticketId)
          throw new Error('Task not found in this workspace');
        setSelectedTicket(data.ticket);
        setAssignedTo(data.ticket.assigned_to ?? '');
        setDetailStaff(data.staff ?? []);
        setSourceReportUrl(
          data.sourceReportUrl &&
            /^\/maintenance\/reports\/[0-9a-f-]{36}$/i.test(
              data.sourceReportUrl
            )
            ? data.sourceReportUrl
            : null
        );
        setAssessmentSource(data.assessmentSource);
        setTicketUpdates(data.updates || []);
        setUpdateStatus(data.ticket.status);
        setUpdatePriority(data.ticket.priority);
        setResolutionNote('');
      } catch (error) {
        if (request !== pendingRequests.current.detail) return;
        setTicketError(
          error instanceof Error
            ? error.message
            : 'Failed to load ticket detail'
        );
        setSelectedTicket(null);
        setTicketUpdates([]);
      } finally {
        if (request === pendingRequests.current.detail) setTicketLoading(false);
      }
    },
    [workspaceId]
  );

  useEffect(() => {
    const requests = pendingRequests.current;
    if (access?.allowed) void loadTickets();
    return () => {
      requests.tickets++;
    };
  }, [access?.allowed, loadTickets]);

  useEffect(() => {
    const requests = pendingRequests.current;
    if (access?.allowed) void loadProperties();
    return () => {
      requests.properties++;
    };
  }, [access?.allowed, loadProperties]);

  useEffect(() => {
    const requests = pendingRequests.current;
    if (selectedTicketId && access?.allowed)
      void loadTicketDetail(selectedTicketId);
    else {
      setSelectedTicket(null);
      setTicketUpdates([]);
      setTicketLoading(false);
      setTicketError(null);
    }
    return () => {
      requests.detail++;
    };
  }, [selectedTicketId, access?.allowed, loadTicketDetail]);

  const submitTicketUpdate = async () => {
    if (
      !canManage ||
      !selectedTicket ||
      selectedTicket.id !== selectedTicketId ||
      updatingTicket
    )
      return;
    const detailRevision = pendingRequests.current.detail;
    setUpdatingTicket(true);
    setTicketError(null);

    try {
      const payload: Record<string, unknown> = {};
      if (updateStatus !== selectedTicket.status) payload.status = updateStatus;
      if (updatePriority !== selectedTicket.priority)
        payload.priority = updatePriority;
      if (assignedTo !== (selectedTicket.assigned_to ?? '')) {
        payload.assignedTo = assignedTo || null;
        payload.expectedAssignedTo = selectedTicket.assigned_to ?? null;
      }
      if (resolutionNote.trim().length > 0)
        payload.resolutionNote = resolutionNote.trim();

      if (Object.keys(payload).length === 0) {
        setUpdatingTicket(false);
        return;
      }

      const response = await fetch(
        `/api/portfolio/tickets/${selectedTicketId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(await getCsrfHeaders()),
          },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data?.message || data?.error || 'Failed to update ticket'
        );
      }

      await loadTickets();
      if (detailRevision === pendingRequests.current.detail)
        await loadTicketDetail(selectedTicketId);
    } catch (error) {
      if (detailRevision === pendingRequests.current.detail)
        setTicketError(
          error instanceof Error ? error.message : 'Failed to update ticket'
        );
    } finally {
      setUpdatingTicket(false);
    }
  };

  const submitNewTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);

    if (!canManage) return;
    if (!newPropertyId) {
      setCreateError('Select a property before creating a ticket.');
      return;
    }

    setCreatingTicket(true);
    try {
      const response = await fetch('/api/portfolio/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(await getCsrfHeaders()),
        },
        body: JSON.stringify({
          orgId: workspaceId,
          propertyId: newPropertyId,
          title: newTitle,
          description: newDescription,
          category: newCategory,
          priority: newPriority,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data?.message || data?.error || 'Failed to create ticket'
        );
      }

      setCreateSuccess('Ticket created.');
      setNewTitle('');
      setNewDescription('');
      setNewCategory('general');
      setNewPriority('medium');

      await loadTickets();
      if (data?.ticket?.id) {
        setSelectedTicketId(data.ticket.id);
        setMobileView('detail');
      }
    } catch (error) {
      setCreateError(
        error instanceof Error ? error.message : 'Failed to create ticket'
      );
    } finally {
      setCreatingTicket(false);
    }
  };

  return (
    <section aria-label='Maintenance tickets' className='min-w-0'>
      {accessLoading && (
        <div className='rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600'>
          Checking portfolio access...
        </div>
      )}

      {!accessLoading && accessError && (
        <div className='rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700'>
          {accessError}
        </div>
      )}

      {!accessLoading && access && !access.allowed && (
        <div className='rounded-xl border border-amber-200 bg-amber-50 p-6'>
          <h2 className='text-lg font-semibold text-amber-900'>
            Portfolio Mode Locked
          </h2>
          <p className='mt-2 text-sm text-amber-800'>
            {access.message ||
              'Upgrade to access landlord and agent maintenance workflows.'}
          </p>
          <div className='mt-4'>
            <Link
              href={access.upgradeUrl || '/pricing?feature=portfolio_mode'}
              className='inline-flex items-center rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700'
            >
              Upgrade Plan
            </Link>
          </div>
        </div>
      )}

      {!accessLoading && access?.allowed && (
        <div className='grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6'>
          {mobileView !== 'inbox' && (
            <button
              type='button'
              onClick={() => setMobileView('inbox')}
              className='inline-flex min-h-11 w-fit items-center gap-2 rounded-lg px-2 text-sm font-semibold text-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-800 lg:hidden'
            >
              <ArrowLeft size={16} aria-hidden='true' /> Back to tickets
            </button>
          )}
          <section
            className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-4 ${
              mobileView === 'inbox' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
              <h2 className='text-sm font-semibold uppercase tracking-wide text-gray-700'>
                Tickets
              </h2>
              <button
                type='button'
                onClick={() => void loadTickets()}
                className='inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-teal-800 hover:bg-teal-50 focus-visible:outline focus-visible:outline-teal-800'
              >
                <RotateCw size={15} aria-hidden='true' /> Refresh
              </button>
            </div>

            {canManage && (
              <button
                type='button'
                onClick={() => setMobileView('create')}
                className='mb-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-800 px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 lg:hidden'
              >
                <Plus size={17} aria-hidden='true' /> New ticket
              </button>
            )}
            <label className='mb-3 block text-xs text-gray-600'>
              Status filter
              <select
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as 'all' | TicketStatus)
                }
                className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
              >
                <option value='all'>All</option>
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {toLabel(status)}
                  </option>
                ))}
              </select>
            </label>

            {canManage && (
              <label className='mb-3 block text-xs text-gray-600'>
                Assignee filter
                <select
                  value={assigneeFilter}
                  onChange={(event) => setAssigneeFilter(event.target.value)}
                  disabled={updatingTicket}
                  className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                >
                  <option value='all'>All assignments</option>
                  <option value='mine'>Assigned to me</option>
                  <option value='unassigned'>Unassigned</option>
                  {staff
                    .filter((person) => person.id !== user.id)
                    .map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                      </option>
                    ))}
                  {!['all', 'mine', 'unassigned'].includes(assigneeFilter) &&
                    !staff.some((person) => person.id === assigneeFilter) && (
                      <option value={assigneeFilter} disabled>
                        Unavailable teammate
                      </option>
                    )}
                </select>
              </label>
            )}

            {ticketsLoading ? (
              <p className='text-sm text-gray-600'>Loading tickets...</p>
            ) : ticketsError ? (
              <p className='text-sm text-red-700'>{ticketsError}</p>
            ) : filteredTickets.length === 0 ? (
              <div className='rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-slate-700'>
                <Inbox
                  size={22}
                  aria-hidden='true'
                  className='mb-3 text-teal-800'
                />
                <p className='text-sm font-semibold text-slate-900'>
                  {statusFilter === 'all' && assigneeFilter === 'all'
                    ? 'No maintenance tickets yet'
                    : 'No tickets match this filter'}
                </p>
                <p className='mt-1 text-sm leading-5'>
                  {statusFilter !== 'all' || assigneeFilter !== 'all'
                    ? 'Try another status or assignee.'
                    : canManage
                      ? 'Create a ticket to record a repair against a property.'
                      : 'Tickets will appear here when your team logs a repair.'}
                </p>
              </div>
            ) : (
              <div className='space-y-2'>
                {filteredTickets.map((ticket) => (
                  <button
                    key={ticket.id}
                    type='button'
                    onClick={() => {
                      setSelectedTicketId(ticket.id);
                      setMobileView('detail');
                    }}
                    className={`w-full rounded-lg border p-3 text-left ${
                      selectedTicketId === ticket.id
                        ? 'border-teal-500 bg-teal-50'
                        : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                    }`}
                  >
                    <p className='break-words text-sm font-medium text-gray-900'>
                      {ticket.title}
                    </p>
                    <p className='mt-1 text-xs text-gray-600'>
                      {toLabel(ticket.priority)} priority ·{' '}
                      {toLabel(ticket.status)}
                    </p>
                    <p className='mt-1 text-xs text-gray-500'>
                      {assignmentLabel(staff, ticket.assigned_to)}
                    </p>
                    <p className='mt-1 text-xs text-gray-500'>
                      {new Date(ticket.created_at).toLocaleString()}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section
            className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-8 ${
              mobileView === 'detail' ? 'block' : 'hidden lg:block'
            }`}
          >
            <h2 className='mb-3 text-sm font-semibold uppercase tracking-wide text-gray-700'>
              Ticket Detail
            </h2>

            {ticketLoading ? (
              <p className='text-sm text-gray-600'>Loading ticket detail...</p>
            ) : ticketError ? (
              <div role='alert' className='text-sm text-red-700'>
                <p>{ticketError}</p>
                {selectedTicketId && (
                  <button
                    type='button'
                    className='min-h-11 font-semibold text-teal-800 underline'
                    onClick={() => void loadTicketDetail(selectedTicketId)}
                  >
                    Reload ticket
                  </button>
                )}
              </div>
            ) : !selectedTicket ? (
              <p className='text-sm text-gray-600'>
                Select a ticket to view details.
              </p>
            ) : (
              <div className='space-y-4'>
                <div className='rounded-lg border border-gray-200 p-4'>
                  <h3 className='text-lg font-semibold text-gray-900'>
                    {selectedTicket.title}
                  </h3>
                  <p className='mt-2 whitespace-pre-wrap break-words text-sm text-gray-700'>
                    {selectedTicket.description}
                  </p>
                  {assessmentSource && (
                    <Link
                      className='mt-2 inline-block text-sm text-teal-800 underline'
                      href={assessmentSource.href}
                    >
                      Open source assessment
                    </Link>
                  )}
                  {sourceReportUrl && (
                    <Link
                      className='mt-2 block text-sm text-teal-800 underline'
                      href={sourceReportUrl}
                    >
                      Open tenant report
                    </Link>
                  )}
                  <div className='mt-3 flex flex-wrap gap-2 text-xs text-gray-600'>
                    <span className='rounded bg-gray-100 px-2 py-1'>
                      Status: {toLabel(selectedTicket.status)}
                    </span>
                    <span className='rounded bg-gray-100 px-2 py-1'>
                      Priority: {toLabel(selectedTicket.priority)}
                    </span>
                    <span className='rounded bg-gray-100 px-2 py-1'>
                      Category: {toLabel(selectedTicket.category)}
                    </span>
                    <span className='rounded bg-teal-50 px-2 py-1 text-teal-900'>
                      Assignee:{' '}
                      {assignmentLabel(detailStaff, selectedTicket.assigned_to)}
                    </span>
                  </div>
                </div>

                <div className='grid grid-cols-1 gap-3 md:grid-cols-2'>
                  <label className='text-sm text-gray-700'>
                    Status
                    <select
                      value={updateStatus}
                      onChange={(event) =>
                        setUpdateStatus(event.target.value as TicketStatus)
                      }
                      className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                    >
                      {STATUS_OPTIONS.map((status) => (
                        <option key={status} value={status}>
                          {toLabel(status)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className='text-sm text-gray-700'>
                    Priority
                    <select
                      value={updatePriority}
                      onChange={(event) =>
                        setUpdatePriority(event.target.value as TicketPriority)
                      }
                      className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                    >
                      {PRIORITY_OPTIONS.map((priority) => (
                        <option key={priority} value={priority}>
                          {toLabel(priority)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {canManage && detailStaff.length > 0 && (
                  <label className='block text-sm text-gray-700'>
                    Assign to
                    <select
                      value={assignedTo}
                      disabled={updatingTicket}
                      onChange={(event) => setAssignedTo(event.target.value)}
                      className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                    >
                      <option value=''>Unassigned</option>
                      {selectedTicket.assigned_to &&
                        !detailStaff.some(
                          (person) => person.id === selectedTicket.assigned_to
                        ) && (
                          <option disabled value={selectedTicket.assigned_to}>
                            Needs reassignment
                          </option>
                        )}
                      {detailStaff.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                          {person.id === user.id ? ' (you)' : ''} ·{' '}
                          {toLabel(person.role)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className='block text-sm text-gray-700'>
                  Resolution note (optional)
                  <textarea
                    value={resolutionNote}
                    onChange={(event) => setResolutionNote(event.target.value)}
                    rows={3}
                    className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                    placeholder='Add context for this update'
                  />
                </label>

                <button
                  type='button'
                  onClick={() => void submitTicketUpdate()}
                  disabled={updatingTicket || !canManage}
                  className='inline-flex items-center rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60'
                >
                  {updatingTicket ? 'Updating...' : 'Update Ticket'}
                </button>

                {canManage && (
                  <PortfolioWorkOrder
                    key={selectedTicket.id}
                    ticketId={selectedTicket.id}
                  />
                )}

                <div>
                  <h4 className='mb-2 text-sm font-semibold text-gray-800'>
                    Timeline
                  </h4>
                  {ticketUpdates.length === 0 ? (
                    <p className='text-sm text-gray-600'>No updates yet.</p>
                  ) : (
                    <div className='space-y-2'>
                      {ticketUpdates.map((update) => (
                        <div
                          key={update.id}
                          className='rounded-md border border-gray-200 p-3'
                        >
                          <p className='text-xs text-gray-500'>
                            {toLabel(update.update_type)} ·{' '}
                            {new Date(update.created_at).toLocaleString()}
                          </p>
                          <p className='mt-1 whitespace-pre-wrap break-words text-sm text-gray-700'>
                            {update.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          <section
            className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-12 ${
              mobileView === 'create' ? 'block' : 'hidden lg:block'
            }`}
          >
            <h2 className='mb-3 text-sm font-semibold uppercase tracking-wide text-gray-700'>
              Create Ticket
            </h2>

            {!canManage && (
              <p className='mb-3 text-sm text-amber-700'>
                Your workspace role does not allow staff ticket changes.
              </p>
            )}

            <form
              onSubmit={submitNewTicket}
              className='grid grid-cols-1 gap-3 md:grid-cols-2'
            >
              <label className='text-sm text-gray-700 md:col-span-1'>
                Property
                <select
                  value={newPropertyId}
                  onChange={(event) => setNewPropertyId(event.target.value)}
                  className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                  disabled={propertiesLoading}
                >
                  <option value=''>Select property</option>
                  {properties.map((property) => (
                    <option key={property.id} value={property.id}>
                      {property.property_name || 'Unnamed property'}
                      {property.address ? ` - ${property.address}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className='text-sm text-gray-700 md:col-span-1'>
                Priority
                <select
                  value={newPriority}
                  onChange={(event) =>
                    setNewPriority(event.target.value as TicketPriority)
                  }
                  className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                >
                  {PRIORITY_OPTIONS.map((priority) => (
                    <option key={priority} value={priority}>
                      {toLabel(priority)}
                    </option>
                  ))}
                </select>
              </label>

              <label className='text-sm text-gray-700 md:col-span-2'>
                Title
                <input
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                  className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                  placeholder='Kitchen sink leaking'
                  required
                  minLength={3}
                  maxLength={200}
                />
              </label>

              <label className='text-sm text-gray-700 md:col-span-1'>
                Category
                <input
                  value={newCategory}
                  onChange={(event) => setNewCategory(event.target.value)}
                  className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                  placeholder='plumbing'
                  maxLength={100}
                />
              </label>

              <label className='text-sm text-gray-700 md:col-span-2'>
                Description
                <textarea
                  value={newDescription}
                  onChange={(event) => setNewDescription(event.target.value)}
                  className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/25 sm:text-sm'
                  placeholder='Describe the issue in detail...'
                  rows={3}
                  required
                  minLength={10}
                  maxLength={5000}
                />
              </label>

              {createError && (
                <p className='text-sm text-red-700 md:col-span-2'>
                  {createError}
                </p>
              )}
              {createSuccess && (
                <p className='text-sm text-emerald-700 md:col-span-2'>
                  {createSuccess}
                </p>
              )}

              <div className='md:col-span-2'>
                <button
                  type='submit'
                  disabled={creatingTicket || !canManage || !newPropertyId}
                  className='inline-flex items-center rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60'
                >
                  {creatingTicket ? 'Creating...' : 'Create Ticket'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
