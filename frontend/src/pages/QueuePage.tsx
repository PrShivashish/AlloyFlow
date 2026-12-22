import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  PlusCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  OpenCasesBadge,
  PoStatusBadge,
  ProgressBadge,
} from '../components/Badge';
import { ErrorSummary } from '../components/ErrorSummary';
import { api, ApiError } from '../lib/api';
import { formatKgDisplay, parseKg } from '../lib/decimal';
import { formatDateOnly, ROLE_LABELS } from '../lib/format';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';
import type { OrdersQueryParams, OrderSummary, PoStatus, UserRole } from '../lib/types';

const PAGE_SIZE = 25;

function parseParams(search: string): {
  q: string;
  supplier: string;
  status: PoStatus | '';
  pending: boolean;
  has_open_cases: boolean;
  page: number;
} {
  const sp = new URLSearchParams(search);
  const rawStatus = sp.get('status');
  let status: PoStatus | '';
  if (rawStatus === 'ALL') {
    status = '';
  } else if (rawStatus === 'CLOSED') {
    status = 'CLOSED';
  } else if (rawStatus === 'OPEN') {
    status = 'OPEN';
  } else {
    status = 'OPEN';
  }
  const pageNum = Number.parseInt(sp.get('page') ?? '1', 10);
  return {
    q: sp.get('q') ?? '',
    supplier: sp.get('supplier') ?? '',
    status,
    pending: sp.get('pending') === 'true',
    has_open_cases: sp.get('has_open_cases') === 'true',
    page: Number.isFinite(pageNum) && pageNum > 0 ? pageNum : 1,
  };
}

function buildSearchString(state: {
  q: string;
  supplier: string;
  status: PoStatus | '';
  pending: boolean;
  has_open_cases: boolean;
  page: number;
}): string {
  const sp = new URLSearchParams();
  if (state.q.trim()) sp.set('q', state.q.trim());
  if (state.supplier) sp.set('supplier', state.supplier);
  if (state.status === '') {
    sp.set('status', 'ALL');
  } else if (state.status === 'CLOSED') {
    sp.set('status', 'CLOSED');
  }
  if (state.pending) sp.set('pending', 'true');
  if (state.has_open_cases) sp.set('has_open_cases', 'true');
  if (state.page > 1) sp.set('page', String(state.page));
  const qs = sp.toString();
  return qs ? `/app/orders?${qs}` : '/app/orders';
}

interface NextStepPresentation {
  label: string;
  actionable: boolean;
}

/**
 * Derive next-step copy and actionability from structured server state codes and quantities —
 * never by parsing English `next_action` strings. Authorization is always enforced server-side.
 */
function resolveQueueNextStep(order: OrderSummary, role: UserRole | undefined): NextStepPresentation {
  if (order.status === 'CLOSED') {
    return { label: 'View record', actionable: true };
  }

  const pendingMkg = parseKg(order.pending_kg) ?? 0n;
  const outstandingMkg = parseKg(order.outstanding_kg) ?? 0n;
  const receivableMkg = parseKg(order.receivable_kg) ?? 0n;
  const hasPendingQa = pendingMkg > 0n;
  const hasOpenCases = order.open_case_count > 0;
  const canReceiveMore = receivableMkg > 0n;

  if (role === 'STORES') {
    if (canReceiveMore) {
      return { label: 'Record delivery', actionable: true };
    }
    if (hasPendingQa) {
      return { label: 'Waiting for QA', actionable: false };
    }
    return { label: 'Waiting for Buyer', actionable: false };
  }

  if (role === 'QA') {
    if (hasPendingQa) {
      return { label: 'Inspect load', actionable: true };
    }
    if (canReceiveMore) {
      return { label: 'Waiting for Stores', actionable: false };
    }
    return { label: 'Waiting for Buyer', actionable: false };
  }

  // BUYER view
  if (hasPendingQa) {
    return { label: 'Waiting for QA', actionable: false };
  }
  if (outstandingMkg === 0n && !hasOpenCases && order.progress === 'FULFILLED') {
    return { label: order.is_issuer ? 'Close order' : 'Ready to close', actionable: order.is_issuer };
  }
  if (outstandingMkg === 0n && hasOpenCases) {
    return {
      label: order.is_issuer
        ? order.open_case_count === 1
          ? 'Resolve case'
          : 'Resolve cases'
        : 'Waiting for Buyer',
      actionable: order.is_issuer,
    };
  }
  if (canReceiveMore) {
    return { label: 'Waiting for Stores', actionable: false };
  }
  return { label: 'Waiting for Buyer', actionable: false };
}

export function QueuePage() {
  const { user, isDemo } = useSession();
  const { search, navigate } = useRouter();

  const filters = useMemo(() => parseParams(search), [search]);
  const [searchDraft, setSearchDraft] = useState(filters.q);
  const [filtersOpenMobile, setFiltersOpenMobile] = useState(false);
  const restoredFocusRef = useRef(false);

  useEffect(() => {
    setSearchDraft(filters.q);
  }, [filters.q]);

  useEffect(() => {
    try {
      sessionStorage.setItem('af_last_queue_url', buildSearchString(filters));
    } catch {
      // ignore storage errors
    }
  }, [filters]);

  const updateFilters = useCallback(
    (
      patch: Partial<{
        q: string;
        supplier: string;
        status: PoStatus | '';
        pending: boolean;
        has_open_cases: boolean;
        page: number;
      }>
    ) => {
      const next = {
        ...filters,
        ...patch,
        page: patch.page !== undefined ? patch.page : 1,
      };
      navigate(buildSearchString(next), { replace: true });
    },
    [filters, navigate]
  );

  const clearFilters = useCallback(() => {
    setSearchDraft('');
    navigate('/app/orders', { replace: true });
  }, [navigate]);

  const queryParams: OrdersQueryParams = useMemo(
    () => ({
      q: filters.q || undefined,
      supplier: filters.supplier || undefined,
      status: filters.status || undefined,
      pending: filters.pending || undefined,
      has_open_cases: filters.has_open_cases || undefined,
      page: filters.page,
      page_size: PAGE_SIZE,
    }),
    [filters]
  );

  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: () => api.getCatalog(),
    staleTime: 5 * 60_000,
  });

  const ordersQuery = useQuery({
    queryKey: ['orders', queryParams],
    queryFn: () => api.listOrders(queryParams),
    placeholderData: (prev) => prev,
  });

  const data = ordersQuery.data;
  const results = useMemo(() => data?.results ?? [], [data?.results]);
  const totalCount = data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : (filters.page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalCount, filters.page * PAGE_SIZE);

  // One-shot deep link from landing page "Try AF-1056 from the first delivery"
  useEffect(() => {
    if (results.length === 0) return;
    let targetNumber: string | null = null;
    try {
      targetNumber = sessionStorage.getItem('af_open_po_number');
    } catch {
      return;
    }
    if (!targetNumber) return;
    const match = results.find((r) => r.number === targetNumber);
    if (match) {
      try {
        sessionStorage.removeItem('af_open_po_number');
      } catch {
        // ignore storage errors
      }
      navigate(`/app/orders/${match.id}`);
    }
  }, [results, navigate]);

  // Restore originating PO row focus and scroll position when returning from an order detail view
  useEffect(() => {
    if (restoredFocusRef.current || ordersQuery.isLoading || results.length === 0) return;
    let lastOrderId: string | null = null;
    try {
      lastOrderId = sessionStorage.getItem('af_last_order_id');
    } catch {
      return;
    }
    if (!lastOrderId) return;
    const exists = results.some((r) => r.id === lastOrderId);
    if (!exists) return;

    restoredFocusRef.current = true;
    try {
      sessionStorage.removeItem('af_last_order_id');
    } catch {
      // ignore storage errors
    }

    window.setTimeout(() => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(`[data-order-link="${lastOrderId}"]`)
      );
      const visible = candidates.find((el) => el.offsetParent !== null);
      if (visible) {
        if (typeof visible.scrollIntoView === 'function') {
          visible.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
        visible.focus({ preventScroll: true });
      }
    }, 0);
  }, [ordersQuery.isLoading, results]);

  const rememberOrderOrigin = useCallback((orderId: string) => {
    try {
      sessionStorage.setItem('af_last_order_id', orderId);
      sessionStorage.setItem('af_last_queue_url', buildSearchString(filters));
    } catch {
      // ignore storage errors
    }
  }, [filters]);

  const pendingOnPage = results.filter((r) => r.pending_kg !== '0.000').length;
  const openCasesOnPage = results.reduce((sum, r) => sum + r.open_case_count, 0);
  const af1056Order = isDemo ? results.find((r) => r.number === 'AF-1056') : undefined;

  const suppliers = catalogQuery.data?.suppliers ?? [];
  const selectedSupplier = suppliers.find((s) => s.code === filters.supplier);

  const secondaryFilterCount =
    (filters.supplier ? 1 : 0) +
    (filters.status !== 'OPEN' ? 1 : 0) +
    (filters.pending ? 1 : 0) +
    (filters.has_open_cases ? 1 : 0);

  const hasActiveFilters = Boolean(filters.q) || secondaryFilterCount > 0;

  const isInitialLoading = ordersQuery.isLoading && !ordersQuery.data;

  const isSessionExpired =
    ordersQuery.isError &&
    ordersQuery.error instanceof ApiError &&
    ordersQuery.error.status === 401;

  const subtitle = (() => {
    if (!user) return '';
    if (user.role === 'QA') {
      return `Showing ${rangeStart}–${rangeEnd} of ${totalCount} ${totalCount === 1 ? 'order' : 'orders'} · ${pendingOnPage} awaiting QA on this page`;
    }
    if (user.role === 'STORES') {
      return `Showing ${rangeStart}–${rangeEnd} of ${totalCount} ${totalCount === 1 ? 'order' : 'orders'} for weighbridge intake`;
    }
    return `Showing ${rangeStart}–${rangeEnd} of ${totalCount} ${totalCount === 1 ? 'order' : 'orders'} · ${openCasesOnPage} open ${openCasesOnPage === 1 ? 'case' : 'cases'} on this page`;
  })();

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    updateFilters({ q: searchDraft });
  };

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (filters.q) {
    activeChips.push({
      key: 'q',
      label: `Search: ${filters.q}`,
      onRemove: () => {
        setSearchDraft('');
        updateFilters({ q: '' });
      },
    });
  }
  if (filters.supplier) {
    activeChips.push({
      key: 'supplier',
      label: `Supplier: ${selectedSupplier ? selectedSupplier.name : filters.supplier}`,
      onRemove: () => updateFilters({ supplier: '' }),
    });
  }
  if (filters.status !== 'OPEN') {
    activeChips.push({
      key: 'status',
      label: `Status: ${filters.status === 'CLOSED' ? 'Closed' : 'All'}`,
      onRemove: () => updateFilters({ status: 'OPEN' }),
    });
  }
  if (filters.pending) {
    activeChips.push({
      key: 'pending',
      label: 'Awaiting QA',
      onRemove: () => updateFilters({ pending: false }),
    });
  }
  if (filters.has_open_cases) {
    activeChips.push({
      key: 'cases',
      label: 'Open cases',
      onRemove: () => updateFilters({ has_open_cases: false }),
    });
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Compact page header — keeps first PO visible high on 360×800 phones */}
      <header className="flex flex-wrap items-center justify-between gap-2 sm:items-end sm:gap-3">
        <div className="min-w-0">
          {user && (
            <p className="hidden text-xs text-af-muted sm:block">
              {user.plant.name} · {ROLE_LABELS[user.role]}
            </p>
          )}
          <h1 className="text-[26px] font-semibold leading-tight tracking-tight text-af-ink sm:text-[28px]">
            Work queue
          </h1>
          <p className="mt-0.5 text-xs text-af-muted tabular-nums sm:text-sm">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void ordersQuery.refetch()}
            disabled={ordersQuery.isFetching}
            aria-label="Refresh work queue"
            className="af-btn-secondary min-h-[36px] px-2.5 py-1.5 text-xs sm:min-h-[40px] sm:px-3 sm:py-2 sm:text-sm"
          >
            <RefreshCw
              className={`h-4 w-4 ${ordersQuery.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {user?.role === 'BUYER' && (
            <Link
              to="/app/orders/new"
              className="af-btn-primary min-h-[36px] px-3 py-1.5 text-xs sm:min-h-[40px] sm:px-4 sm:py-2 sm:text-sm"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              Issue PO
            </Link>
          )}
        </div>
      </header>

      {/* Short guided entry link for demo visitors trying AF-1056 */}
      {af1056Order && af1056Order.status === 'OPEN' && af1056Order.version === 1 && (
        <div className="flex items-center justify-between gap-2 rounded-control border border-af-line bg-af-card px-3 py-1.5 text-xs text-af-muted sm:px-3.5 sm:py-2 sm:text-sm">
          <span className="min-w-0 truncate">
            Try <strong className="font-medium text-af-ink">AF-1056</strong>{' '}
            <span className="hidden sm:inline">from v1 (Stores records the first delivery)</span>
            <span className="sm:hidden">from v1</span>
          </span>
          <Link
            to={`/app/orders/${af1056Order.id}`}
            onClick={() => rememberOrderOrigin(af1056Order.id)}
            className="shrink-0 font-semibold text-af-primary underline decoration-af-primary-border underline-offset-4 hover:text-af-primary-hover"
          >
            Open
          </Link>
        </div>
      )}

      {/* Main queue panel: integrated filter toolbar + ledger table */}
      <section aria-label="Purchase order queue" className="af-panel overflow-hidden">
        {/* Filter toolbar — compact on phone with collapsible secondary filters */}
        <div
          aria-label="Queue filters"
          className="border-b border-af-line bg-af-card px-3 py-2.5 sm:px-5 sm:py-3.5"
        >
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 gap-2 sm:max-w-sm">
                <form
                  onSubmit={handleSearchSubmit}
                  className="flex min-w-0 flex-1 gap-1.5 sm:gap-2"
                >
                  <div className="relative min-w-0 flex-1">
                    <label htmlFor="queue-search" className="sr-only">
                      Search purchase orders by PO number, material, or lot
                    </label>
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-af-faint"
                      aria-hidden="true"
                    />
                    <input
                      id="queue-search"
                      type="search"
                      value={searchDraft}
                      onChange={(e) => setSearchDraft(e.target.value)}
                      placeholder="Search orders"
                      className="af-input min-h-[38px] pl-9 sm:min-h-[40px]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="af-btn-secondary min-h-[38px] shrink-0 px-3 sm:min-h-[40px]"
                  >
                    Search
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => setFiltersOpenMobile((prev) => !prev)}
                  aria-expanded={filtersOpenMobile}
                  aria-controls="queue-secondary-filters"
                  className={`af-btn-secondary min-h-[38px] shrink-0 gap-1 px-2.5 text-xs sm:hidden ${
                    secondaryFilterCount > 0
                      ? 'border-af-primary bg-af-primary-soft text-af-primary-ink'
                      : ''
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filters</span>
                  {secondaryFilterCount > 0 && (
                    <span className="font-mono font-semibold tabular-nums">
                      ({secondaryFilterCount})
                    </span>
                  )}
                </button>
              </div>

              <div
                id="queue-secondary-filters"
                className={`${
                  filtersOpenMobile ? 'flex' : 'hidden'
                } flex-col gap-2 sm:flex sm:flex-row sm:items-center`}
              >
                <div className="min-w-0 sm:w-48 lg:w-56">
                  <label htmlFor="queue-supplier" className="sr-only">
                    Filter by supplier
                  </label>
                  <select
                    id="queue-supplier"
                    value={filters.supplier}
                    onChange={(e) => updateFilters({ supplier: e.target.value })}
                    className="af-input"
                  >
                    <option value="">All suppliers</option>
                    {suppliers.map((sup) => (
                      <option key={sup.id} value={sup.code}>
                        {sup.name} ({sup.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0 sm:w-36">
                  <label htmlFor="queue-status" className="sr-only">
                    Order status
                  </label>
                  <select
                    id="queue-status"
                    value={filters.status}
                    onChange={(e) =>
                      updateFilters({ status: e.target.value as PoStatus | '' })
                    }
                    className="af-input"
                  >
                    <option value="OPEN">Open orders</option>
                    <option value="CLOSED">Closed orders</option>
                    <option value="">All statuses</option>
                  </select>
                </div>
              </div>
            </div>

            <div
              className={`${
                filtersOpenMobile ? 'flex' : 'hidden'
              } flex-wrap items-center gap-2 sm:flex`}
            >
              <button
                type="button"
                aria-pressed={filters.pending}
                onClick={() => updateFilters({ pending: !filters.pending })}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-control border px-3 py-1.5 text-sm font-medium transition-colors ${
                  filters.pending
                    ? 'border-af-copper-accent bg-af-copper-soft text-af-copper-ink'
                    : 'border-af-control bg-af-card text-af-muted hover:bg-af-paper hover:text-af-ink'
                }`}
              >
                Awaiting QA
              </button>
              <button
                type="button"
                aria-pressed={filters.has_open_cases}
                onClick={() =>
                  updateFilters({ has_open_cases: !filters.has_open_cases })
                }
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-control border px-3 py-1.5 text-sm font-medium transition-colors ${
                  filters.has_open_cases
                    ? 'border-af-copper-accent bg-af-copper-soft text-af-copper-ink'
                    : 'border-af-control bg-af-card text-af-muted hover:bg-af-paper hover:text-af-ink'
                }`}
              >
                Open cases
              </button>
            </div>
          </div>

          {hasActiveFilters && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-af-rule-subtle pt-2.5">
              {activeChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex max-w-full items-center gap-1 rounded-ticket border border-af-line bg-af-paper px-2.5 py-0.5 text-xs font-medium text-af-ink"
                >
                  <span className="truncate">{chip.label}</span>
                  <button
                    type="button"
                    onClick={chip.onRemove}
                    aria-label={`Remove filter: ${chip.label}`}
                    className="ml-0.5 rounded p-0.5 text-af-muted hover:bg-af-subtle hover:text-af-ink"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={clearFilters}
                className="af-btn-ghost min-h-[28px] px-2 py-0.5 text-xs font-semibold text-af-primary hover:bg-af-primary-soft hover:text-af-primary-ink"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>

        {/* Error state */}
        {ordersQuery.isError && (
          <div className="border-b border-af-line p-4 sm:p-5">
            <ErrorSummary
              title={
                isSessionExpired
                  ? 'Your session has expired'
                  : 'Could not load purchase orders'
              }
              message={
                isSessionExpired
                  ? 'Sign in again to continue reviewing and updating purchase orders.'
                  : ordersQuery.error instanceof ApiError
                    ? ordersQuery.error.message
                    : 'An unexpected error occurred while fetching the work queue.'
              }
              requestId={
                ordersQuery.error instanceof ApiError
                  ? ordersQuery.error.requestId
                  : null
              }
              actions={
                isSessionExpired ? (
                  <Link to="/login" className="af-btn-primary">
                    Sign in again
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => void ordersQuery.refetch()}
                    className="af-btn-danger"
                  >
                    Retry
                  </button>
                )
              }
            />
          </div>
        )}

        {/* Body */}
        {isInitialLoading ? (
          <div
            aria-busy="true"
            aria-label="Loading purchase orders"
            className="divide-y divide-af-line px-4 sm:px-5"
          >
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-4 py-4"
              >
                <div className="space-y-2">
                  <div className="af-skeleton h-4 w-28" />
                  <div className="af-skeleton h-3 w-48" />
                </div>
                <div className="flex items-center gap-4">
                  <div className="af-skeleton h-4 w-20" />
                  <div className="af-skeleton h-4 w-20" />
                  <div className="af-skeleton h-5 w-24" />
                </div>
              </div>
            ))}
          </div>
        ) : !ordersQuery.isError && results.length === 0 ? (
          <div className="px-4 py-12 text-center sm:px-6">
            <ClipboardList
              className="mx-auto h-8 w-8 text-af-faint"
              aria-hidden="true"
            />
            <h2 className="mt-3 text-base font-semibold text-af-ink">
              No purchase orders match these filters
            </h2>
            <p className="mt-1 text-sm text-af-muted">
              {hasActiveFilters
                ? 'Your current filters are still applied. Clear them to view all open orders.'
                : 'No purchase orders have been issued for this plant yet.'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="af-btn-secondary"
                >
                  Clear filters
                </button>
              )}
              {user?.role === 'BUYER' && (
                <Link to="/app/orders/new" className="af-btn-primary">
                  Issue PO
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Desktop semantic table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-af-line bg-af-paper text-xs font-medium text-af-muted">
                  <tr>
                    <th scope="col" className="py-3 pl-5 pr-3">
                      PO
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Supplier
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Material
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      Ordered
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      Outstanding
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      Awaiting QA
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Cases
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Due
                    </th>
                    <th scope="col" className="py-3 pl-3 pr-5 text-right">
                      Next step
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-af-line bg-af-card">
                  {results.map((order) => {
                    const hasPending = order.pending_kg !== '0.000';
                    const isClosed = order.status === 'CLOSED';
                    const nextStep = resolveQueueNextStep(order, user?.role);

                    return (
                      <tr
                        key={order.id}
                        className="af-interactive-row align-top transition-colors"
                      >
                        <td className="whitespace-nowrap py-3 pl-5 pr-3">
                          <Link
                            to={`/app/orders/${order.id}`}
                            data-order-link={order.id}
                            onClick={() => rememberOrderOrigin(order.id)}
                            className="font-mono text-sm font-semibold text-af-primary hover:text-af-primary-hover hover:underline"
                          >
                            {order.number}
                          </Link>
                          <div className="mt-1 flex items-center gap-1.5">
                            <PoStatusBadge status={order.status} />
                            <span className="font-mono text-xs text-af-faint tabular-nums">
                              v{order.version}
                            </span>
                          </div>
                        </td>
                        <td className="max-w-[200px] px-3 py-3">
                          <div className="break-words font-medium text-af-ink">
                            {order.supplier_name}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-af-faint">
                            {order.supplier_code}
                          </div>
                        </td>
                        <td className="max-w-[220px] px-3 py-3">
                          <div className="break-words text-af-ink">
                            {order.material_name}
                          </div>
                          <div className="mt-0.5 text-xs text-af-muted">
                            {order.grade} ·{' '}
                            <span className="font-mono">
                              {order.spec_ref} r{order.spec_revision}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right text-af-muted tabular-nums">
                          {formatKgDisplay(order.ordered_kg, { unit: true })}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-af-ink tabular-nums">
                          {formatKgDisplay(order.outstanding_kg, { unit: true })}
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-3 text-right tabular-nums ${
                            hasPending
                              ? 'font-semibold text-af-copper-ink'
                              : 'text-af-faint'
                          }`}
                        >
                          {formatKgDisplay(order.pending_kg, { unit: true })}
                        </td>
                        <td className="px-3 py-3">
                          <OpenCasesBadge count={order.open_case_count} />
                          {!isClosed && (
                            <div className="mt-1">
                              <ProgressBadge progress={order.progress} />
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-sm text-af-muted tabular-nums">
                          {formatDateOnly(order.due_date)}
                        </td>
                        <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                          {nextStep.actionable ? (
                            <Link
                              to={`/app/orders/${order.id}`}
                              onClick={() => rememberOrderOrigin(order.id)}
                              className={
                                isClosed
                                  ? 'text-sm font-medium text-af-muted underline decoration-af-line underline-offset-4 hover:text-af-ink'
                                  : 'text-sm font-semibold text-af-primary underline decoration-af-primary-border underline-offset-4 transition-colors hover:text-af-primary-hover hover:decoration-af-primary'
                              }
                            >
                              {nextStep.label}
                            </Link>
                          ) : (
                            <span className="text-sm text-af-muted">
                              {nextStep.label}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Tablet compact two-line rows (768–1023px) */}
            <ul className="hidden divide-y divide-af-line md:block lg:hidden">
              {results.map((order) => {
                const hasPending = order.pending_kg !== '0.000';
                const isClosed = order.status === 'CLOSED';
                const nextStep = resolveQueueNextStep(order, user?.role);

                return (
                  <li key={order.id} className="bg-af-card px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Link
                          to={`/app/orders/${order.id}`}
                          data-order-link={order.id}
                          onClick={() => rememberOrderOrigin(order.id)}
                          className="shrink-0 font-mono text-sm font-semibold text-af-primary hover:underline"
                        >
                          {order.number}
                        </Link>
                        <span className="min-w-0 truncate text-sm font-medium text-af-ink">
                          {order.supplier_name}
                        </span>
                        <PoStatusBadge status={order.status} />
                      </div>
                      <div className="flex shrink-0 items-center gap-4 text-xs tabular-nums">
                        <span className="text-af-muted">
                          Due {formatDateOnly(order.due_date)}
                        </span>
                        <span className="min-w-[96px] text-right font-semibold text-af-ink">
                          {formatKgDisplay(order.outstanding_kg, { unit: true })}
                        </span>
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-3 text-xs">
                      <div className="flex min-w-0 items-center gap-2 text-af-muted">
                        <span className="truncate">
                          {order.material_name} ({order.grade})
                        </span>
                        {hasPending && (
                          <span className="shrink-0 font-medium text-af-copper-ink tabular-nums">
                            · {formatKgDisplay(order.pending_kg, { unit: true })} awaiting QA
                          </span>
                        )}
                        <OpenCasesBadge count={order.open_case_count} />
                      </div>
                      <div className="shrink-0">
                        {nextStep.actionable ? (
                          <Link
                            to={`/app/orders/${order.id}`}
                            onClick={() => rememberOrderOrigin(order.id)}
                            className={
                              isClosed
                                ? 'font-medium text-af-muted underline underline-offset-4 hover:text-af-ink'
                                : 'font-semibold text-af-primary underline underline-offset-4 hover:text-af-primary-hover'
                            }
                          >
                            {nextStep.label}
                          </Link>
                        ) : (
                          <span className="text-af-muted">{nextStep.label}</span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Phone compact rows (360–767px) — specs behind disclosure so orders stay above the fold */}
            <ul className="divide-y divide-af-line md:hidden">
              {results.map((order) => {
                const hasPending = order.pending_kg !== '0.000';
                const isClosed = order.status === 'CLOSED';
                const nextStep = resolveQueueNextStep(order, user?.role);

                return (
                  <li key={order.id} className="bg-af-card px-3.5 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/app/orders/${order.id}`}
                            data-order-link={order.id}
                            onClick={() => rememberOrderOrigin(order.id)}
                            className="font-mono text-sm font-semibold text-af-primary hover:underline"
                          >
                            {order.number}
                          </Link>
                          <PoStatusBadge status={order.status} />
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-af-ink">
                          {order.supplier_name}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-sm font-semibold text-af-ink">
                          {formatKgDisplay(order.outstanding_kg, { unit: true })}
                        </div>
                        <div className="text-[11px] text-af-muted">
                          Due {formatDateOnly(order.due_date)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <OpenCasesBadge count={order.open_case_count} />
                        {hasPending && (
                          <span className="font-medium text-af-copper-ink tabular-nums">
                            {formatKgDisplay(order.pending_kg, { unit: true })} QA
                          </span>
                        )}
                      </div>
                      {nextStep.actionable ? (
                        <Link
                          to={`/app/orders/${order.id}`}
                          onClick={() => rememberOrderOrigin(order.id)}
                          className={
                            isClosed
                              ? 'font-medium text-af-muted underline underline-offset-4 hover:text-af-ink'
                              : 'font-semibold text-af-primary underline underline-offset-4 hover:text-af-primary-hover'
                          }
                        >
                          {nextStep.label}
                        </Link>
                      ) : (
                        <span className="text-af-muted">{nextStep.label}</span>
                      )}
                    </div>

                    <details className="mt-1.5">
                      <summary className="cursor-pointer select-none text-[11px] font-medium text-af-faint hover:text-af-ink">
                        Material details
                      </summary>
                      <p className="mt-1 break-words text-xs text-af-muted">
                        {order.material_name} · {order.grade}{' '}
                        <span className="font-mono">
                          ({order.spec_ref} r{order.spec_revision})
                        </span>{' '}
                        · v{order.version}
                      </p>
                    </details>
                  </li>
                );
              })}
            </ul>

            {/* Pagination bar distinguishing page vs global total */}
            {totalCount > 0 && (
              <nav
                aria-label="Purchase orders pagination"
                className="flex flex-wrap items-center justify-between gap-3 border-t border-af-line bg-af-paper px-4 py-2.5 text-xs text-af-muted sm:px-5"
              >
                <div className="tabular-nums">
                  Showing{' '}
                  <span className="font-semibold text-af-ink">
                    {rangeStart}–{rangeEnd}
                  </span>{' '}
                  of{' '}
                  <span className="font-semibold text-af-ink">{totalCount}</span>{' '}
                  {totalCount === 1 ? 'order' : 'orders'}
                  {totalPages > 1 && (
                    <>
                      {' '}
                      · Page{' '}
                      <span className="font-semibold text-af-ink">
                        {filters.page}
                      </span>{' '}
                      of{' '}
                      <span className="font-semibold text-af-ink">
                        {totalPages}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={filters.page <= 1 || ordersQuery.isFetching}
                    onClick={() => updateFilters({ page: filters.page - 1 })}
                    className="af-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={filters.page >= totalPages || ordersQuery.isFetching}
                    onClick={() => updateFilters({ page: filters.page + 1 })}
                    className="af-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}
