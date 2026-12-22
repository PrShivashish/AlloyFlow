import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  FileWarning,
  Lock,
  Plus,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  OpenCasesBadge,
  PoStatusBadge,
  ProgressBadge,
} from '../components/Badge';
import { ErrorSummary } from '../components/ErrorSummary';
import { AuditTimeline } from '../components/order/AuditTimeline';
import { CaseResolveModal } from '../components/order/CaseResolveModal';
import { CasesList } from '../components/order/CasesList';
import { CloseOrderModal } from '../components/order/CloseOrderModal';
import { InspectionFormModal } from '../components/order/InspectionFormModal';
import { ReceiptFormModal } from '../components/order/ReceiptFormModal';
import { ReceiptsList } from '../components/order/ReceiptsList';
import { ReconciliationLedger } from '../components/order/ReconciliationLedger';
import { api, ApiError } from '../lib/api';
import { formatKgDisplay, formatPctDisplay } from '../lib/decimal';
import { formatDateOnly, formatDateTimeIST } from '../lib/format';
import { Link } from '../lib/router';
import { useSession } from '../lib/session';
import type { CaseItem, ReceiptItem } from '../lib/types';

const RECEIPTS_PAGE_SIZE = 25;
const CASES_PAGE_SIZE = 25;
const EVENTS_PAGE_SIZE = 25;

type SectionKey = 'receipts' | 'cases' | 'history';

interface OrderDetailPageProps {
  orderId: string;
}

export function OrderDetailPage({ orderId }: OrderDetailPageProps) {
  const { user } = useSession();
  const queryClient = useQueryClient();

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [inspectReceipt, setInspectReceipt] = useState<ReceiptItem | null>(null);
  const [resolveCaseItem, setResolveCaseItem] = useState<CaseItem | null>(null);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionKey>('receipts');

  const [receiptsPage, setReceiptsPage] = useState(1);
  const [casesPage, setCasesPage] = useState(1);
  const [eventsPage, setEventsPage] = useState(1);

  const backToQueueUrl = (() => {
    try {
      const saved = sessionStorage.getItem('af_last_queue_url');
      if (saved && (saved === '/app/orders' || saved.startsWith('/app/orders?'))) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return '/app/orders';
  })();

  useEffect(() => {
    setReceiptsPage(1);
    setCasesPage(1);
    setEventsPage(1);
  }, [orderId]);

  const timezone = user?.plant.timezone ?? 'Asia/Kolkata';

  const orderQuery = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => api.getOrder(orderId),
  });

  const receiptsQuery = useQuery({
    queryKey: ['order', orderId, 'receipts', receiptsPage],
    queryFn: () => api.getOrderReceipts(orderId, receiptsPage, RECEIPTS_PAGE_SIZE),
    enabled: orderQuery.isSuccess,
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === orderId ? prev : undefined,
  });

  const casesQuery = useQuery({
    queryKey: ['order', orderId, 'cases', casesPage],
    queryFn: () => api.getOrderCases(orderId, casesPage, CASES_PAGE_SIZE),
    enabled: orderQuery.isSuccess,
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === orderId ? prev : undefined,
  });

  const eventsQuery = useQuery({
    queryKey: ['order', orderId, 'events', eventsPage],
    queryFn: () => api.getOrderEvents(orderId, eventsPage, EVENTS_PAGE_SIZE),
    enabled: orderQuery.isSuccess,
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === orderId ? prev : undefined,
  });

  // Track order.version and automatically refresh related sub-resources when it advances
  const orderVersion = orderQuery.data?.version;
  const prevVersionRef = useRef<number | undefined>(undefined);
  const prevOrderIdRef = useRef<string>(orderId);

  useEffect(() => {
    if (prevOrderIdRef.current !== orderId) {
      prevOrderIdRef.current = orderId;
      prevVersionRef.current = orderVersion;
      return;
    }
    if (
      orderVersion !== undefined &&
      prevVersionRef.current !== undefined &&
      orderVersion > prevVersionRef.current
    ) {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['order', orderId, 'receipts'] }),
        queryClient.invalidateQueries({ queryKey: ['order', orderId, 'cases'] }),
        queryClient.invalidateQueries({ queryKey: ['order', orderId, 'events'] }),
      ]);
    }
    if (orderVersion !== undefined) {
      prevVersionRef.current = orderVersion;
    }
  }, [orderId, orderVersion, queryClient]);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['order', orderId], exact: true }),
      queryClient.invalidateQueries({ queryKey: ['order', orderId, 'receipts'] }),
      queryClient.invalidateQueries({ queryKey: ['order', orderId, 'cases'] }),
      queryClient.invalidateQueries({ queryKey: ['order', orderId, 'events'] }),
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
    ]);
  }, [queryClient, orderId]);

  const refreshOrderOnly = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: ['order', orderId], exact: true });
  }, [queryClient, orderId]);

  const jumpToSection = useCallback((section: SectionKey) => {
    setActiveSection(section);
    const target = document.getElementById(`section-${section}`);
    if (target) {
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
      target.focus({ preventScroll: true });
    }
  }, []);

  if (orderQuery.isLoading) {
    return (
      <div aria-busy="true" aria-label="Loading purchase order" className="space-y-4">
        <div className="af-panel space-y-3 p-6">
          <div className="af-skeleton h-7 w-40" />
          <div className="af-skeleton h-4 w-72 max-w-full" />
          <div className="af-skeleton h-4 w-56 max-w-full" />
        </div>
        <div className="af-panel space-y-4 p-6">
          <div className="af-skeleton h-4 w-48" />
          <div className="af-skeleton h-2 w-full" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="af-skeleton h-12" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (orderQuery.isError && !orderQuery.data) {
    const err = orderQuery.error;
    const isNotFound = err instanceof ApiError && err.status === 404;
    return (
      <div className="mx-auto max-w-xl space-y-4 py-6">
        <Link
          to={backToQueueUrl}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-af-muted hover:text-af-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to work queue
        </Link>
        <ErrorSummary
          title={isNotFound ? 'Purchase order not found' : 'Could not load purchase order'}
          message={
            isNotFound
              ? 'This purchase order does not exist or is not accessible from your plant.'
              : err instanceof ApiError
                ? err.message
                : 'An unexpected error occurred.'
          }
          requestId={err instanceof ApiError ? err.requestId : null}
          actions={
            !isNotFound ? (
              <button
                type="button"
                onClick={() => void orderQuery.refetch()}
                className="af-btn-danger"
              >
                Retry
              </button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const order = orderQuery.data;
  if (!order) return null;

  const isIssuingBuyer = user?.role === 'BUYER' && order.is_issuer;
  const showRecordDelivery =
    order.status === 'OPEN' && order.allowed_actions.can_post_receipt;
  const canCloseNow =
    isIssuingBuyer && order.status === 'OPEN' && order.allowed_actions.can_close_order;
  const hasBlockers = order.status === 'OPEN' && order.blockers.length > 0;
  const onlyCasesBlockClosure =
    order.status === 'OPEN' &&
    order.open_case_count > 0 &&
    order.outstanding_kg === '0.000' &&
    order.pending_kg === '0.000';
  const waitingFirstDelivery =
    order.status === 'OPEN' &&
    order.receipt_count === 0 &&
    order.received_kg === '0.000';
  const receiptsTotal = receiptsQuery.data?.count ?? order.receipt_count;
  const casesTotal = casesQuery.data?.count ?? order.total_case_count;
  const eventsTotal = eventsQuery.data?.count ?? 0;

  return (
    <div className="space-y-4">
      {/* Breadcrumb & refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={backToQueueUrl}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-af-muted transition-colors hover:text-af-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to work queue
        </Link>

        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={orderQuery.isFetching}
          className="af-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${orderQuery.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}`}
            aria-hidden="true"
          />
          Refresh
        </button>
      </div>

      {/* Stale data warning when background refresh fails */}
      {orderQuery.isError && orderQuery.data && (
        <ErrorSummary
          tone="warning"
          title="Showing last loaded order data"
          message={
            orderQuery.error instanceof ApiError
              ? orderQuery.error.message
              : 'Could not refresh the latest order details.'
          }
          requestId={orderQuery.error instanceof ApiError ? orderQuery.error.requestId : null}
          autoFocus={false}
          actions={
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="af-btn-secondary"
            >
              Retry refresh
            </button>
          }
        />
      )}

      {/* Confirmation status banner */}
      {statusMessage && (
        <div
          role="status"
          className="af-note-primary flex items-center justify-between gap-3 border border-af-primary-border text-sm"
        >
          <div className="flex min-w-0 items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-words text-af-ink">{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="shrink-0 text-xs font-semibold text-af-primary-ink underline underline-offset-2 hover:text-af-ink"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Order header panel */}
      <header className="af-panel overflow-hidden">
        <div className="flex flex-col gap-4 p-4 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-2xl font-semibold tracking-tight text-af-ink">
                {order.number}
              </h1>
              <span className="rounded-ticket border border-af-line bg-af-paper px-1.5 py-0.5 font-mono text-xs font-medium text-af-muted tabular-nums">
                v{order.version}
              </span>
              <PoStatusBadge status={order.status} />
              {order.status !== 'CLOSED' && (
                <ProgressBadge progress={order.progress} />
              )}
              <OpenCasesBadge count={order.open_case_count} />
            </div>

            <div className="break-words text-base font-medium text-af-ink">
              {order.supplier.name}{' '}
              <span className="font-mono text-xs font-normal text-af-faint">
                ({order.supplier.code})
              </span>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-af-muted">
              <span className="break-words">
                {order.material.name} ·{' '}
                <strong className="font-medium text-af-ink">
                  {order.material.grade}
                </strong>
              </span>
              <span>
                Spec{' '}
                <strong className="font-mono font-medium text-af-ink">
                  {order.material.spec_ref} r{order.material.spec_revision}
                </strong>
              </span>
              <span className="tabular-nums">
                Tolerance{' '}
                <strong className="font-medium text-af-ink">
                  ±{formatPctDisplay(order.tolerance_pct)}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Calendar className="h-3.5 w-3.5 text-af-faint" aria-hidden="true" />
                Due {formatDateOnly(order.due_date)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-af-faint" aria-hidden="true" />
                Issued by {order.issuer_label}
              </span>
            </div>
          </div>

          {/* Role-appropriate primary action (never invite opening a disabled close modal as primary) */}
          <div className="flex flex-wrap gap-2 lg:shrink-0">
            {showRecordDelivery && (
              <button
                type="button"
                onClick={() => setReceiptModalOpen(true)}
                className="af-btn-primary flex-1 sm:flex-none"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Record delivery
              </button>
            )}

            {canCloseNow && (
              <button
                type="button"
                onClick={() => setCloseModalOpen(true)}
                className="af-btn-primary flex-1 sm:flex-none"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                Close order
              </button>
            )}

            {!canCloseNow && isIssuingBuyer && order.status === 'OPEN' && onlyCasesBlockClosure && (
              <button
                type="button"
                onClick={() => jumpToSection('cases')}
                className="af-btn-primary flex-1 sm:flex-none"
              >
                Review open {order.open_case_count === 1 ? 'case' : 'cases'}
              </button>
            )}

            {!canCloseNow &&
              isIssuingBuyer &&
              order.status === 'OPEN' &&
              !onlyCasesBlockClosure &&
              !waitingFirstDelivery && (
                <button
                  type="button"
                  onClick={() => setCloseModalOpen(true)}
                  className="af-btn-secondary flex-1 sm:flex-none"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Closure blockers
                </button>
              )}
          </div>
        </div>

        {/* Next action / Blockers / Closed read-only notice */}
        {order.status === 'CLOSED' ? (
          <div className="border-t border-af-line bg-af-paper px-4 py-3 sm:px-6">
            <div className="af-note-primary flex flex-wrap items-center gap-2 text-sm">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-af-ink tabular-nums">
                Read-only closed record
                {order.closed_at
                  ? ` · Closed ${formatDateTimeIST(order.closed_at, timezone)}`
                  : ''}
                . All weighbridge receipts, inspections, and discrepancy cases are permanently preserved.
              </span>
            </div>
          </div>
        ) : hasBlockers ? (
          <div className="border-t border-af-line bg-af-card px-4 py-3 sm:px-6">
            <div className="af-note-copper flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2.5">
                <FileWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  {waitingFirstDelivery && isIssuingBuyer ? (
                    <span>
                      <strong className="font-semibold text-af-ink">
                        Waiting for Stores to record the first delivery.
                      </strong>{' '}
                      <span className="tabular-nums">
                        {formatKgDisplay(order.outstanding_kg, { unit: true })} due.
                      </span>
                    </span>
                  ) : (
                    <>
                      <span className="font-semibold text-af-ink">
                        Next action before closure:{' '}
                      </span>
                      <span className="tabular-nums">{order.blockers.join(' · ')}</span>
                    </>
                  )}
                </div>
              </div>
              {!(isIssuingBuyer && onlyCasesBlockClosure) && (
                <div className="flex shrink-0 flex-wrap gap-3 pl-6 text-xs font-semibold sm:pl-0">
                  {order.pending_kg !== '0.000' && (
                    <a
                      href="#section-receipts"
                      onClick={(e) => {
                        e.preventDefault();
                        jumpToSection('receipts');
                      }}
                      className="text-af-copper-ink underline underline-offset-4 hover:text-af-ink"
                    >
                      Go to receipts
                    </a>
                  )}
                  {order.open_case_count > 0 && (
                    <a
                      href="#section-cases"
                      onClick={(e) => {
                        e.preventDefault();
                        jumpToSection('cases');
                      }}
                      className="text-af-copper-ink underline underline-offset-4 hover:text-af-ink"
                    >
                      Review open {order.open_case_count === 1 ? 'case' : 'cases'}
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : canCloseNow ? (
          <div className="border-t border-af-line bg-af-card px-4 py-3 sm:px-6">
            <div className="af-note-primary flex items-center gap-2.5 text-sm">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-af-ink">
                All closure checks passed. You can permanently close{' '}
                <strong className="font-mono font-semibold">{order.number}</strong>{' '}
                as a read-only record.
              </span>
            </div>
          </div>
        ) : null}
      </header>

      {/* Reconciliation Ledger */}
      <ReconciliationLedger order={order} />

      {/* In-page section jump links (honest anchors, not hidden tab panels) */}
      <nav
        aria-label="Jump to order section"
        className="flex flex-wrap items-center gap-2 border-b border-af-line pb-2.5"
      >
        <span className="mr-1 text-xs font-medium text-af-faint">Jump to:</span>
        {(
          [
            { key: 'receipts', label: 'Receipts', count: receiptsTotal },
            {
              key: 'cases',
              label: 'Discrepancy cases',
              count: casesTotal,
              alertCount: order.open_case_count,
            },
            { key: 'history', label: 'Audit history', count: eventsTotal },
          ] as const
        ).map((item) => {
          const isActive = activeSection === item.key;
          return (
            <a
              key={item.key}
              href={`#section-${item.key}`}
              onClick={(e) => {
                e.preventDefault();
                jumpToSection(item.key);
              }}
              aria-current={isActive ? 'location' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-control border px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-af-primary bg-af-primary-soft text-af-primary-ink'
                  : 'border-af-line bg-af-card text-af-muted hover:border-af-control hover:text-af-ink'
              }`}
            >
              <span>{item.label}</span>
              <span
                className={`rounded-ticket px-1.5 py-0.5 font-mono text-xs tabular-nums ${
                  'alertCount' in item && item.alertCount > 0
                    ? 'bg-af-copper-soft font-semibold text-af-copper-ink'
                    : 'bg-af-subtle text-af-muted'
                }`}
              >
                {item.count}
              </span>
            </a>
          );
        })}
      </nav>

      {/* Deliveries & Inspections */}
      <div id="section-receipts" tabIndex={-1} className="scroll-mt-16 outline-none">
        <ReceiptsList
          receipts={receiptsQuery.data?.results ?? []}
          timezone={timezone}
          canInspect={order.status === 'OPEN' && order.allowed_actions.can_inspect_receipt}
          onInspect={(receipt) => setInspectReceipt(receipt)}
          loading={receiptsQuery.isLoading}
          isFetching={receiptsQuery.isFetching}
          error={receiptsQuery.isError ? (receiptsQuery.error as Error) : null}
          onRetry={() => void receiptsQuery.refetch()}
          totalCount={receiptsTotal}
          page={receiptsPage}
          pageSize={RECEIPTS_PAGE_SIZE}
          onPageChange={setReceiptsPage}
        />
      </div>

      {/* Discrepancy Cases */}
      <div id="section-cases" tabIndex={-1} className="scroll-mt-16 outline-none">
        <CasesList
          cases={casesQuery.data?.results ?? []}
          timezone={timezone}
          canResolveCase={order.status === 'OPEN' && order.allowed_actions.can_resolve_case}
          onResolve={(item) => setResolveCaseItem(item)}
          loading={casesQuery.isLoading}
          isFetching={casesQuery.isFetching}
          error={casesQuery.isError ? (casesQuery.error as Error) : null}
          onRetry={() => void casesQuery.refetch()}
          openCaseCount={order.open_case_count}
          totalCount={casesTotal}
          page={casesPage}
          pageSize={CASES_PAGE_SIZE}
          onPageChange={setCasesPage}
        />
      </div>

      {/* Audit History */}
      <div id="section-history" tabIndex={-1} className="scroll-mt-16 outline-none">
        <AuditTimeline
          events={eventsQuery.data?.results ?? []}
          timezone={timezone}
          loading={eventsQuery.isLoading}
          isFetching={eventsQuery.isFetching}
          error={eventsQuery.isError ? (eventsQuery.error as Error) : null}
          onRetry={() => void eventsQuery.refetch()}
          totalCount={eventsTotal}
          page={eventsPage}
          pageSize={EVENTS_PAGE_SIZE}
          onPageChange={setEventsPage}
        />
      </div>

      {/* Modals */}
      <ReceiptFormModal
        open={receiptModalOpen}
        onClose={() => setReceiptModalOpen(false)}
        order={order}
        onRefreshOrder={refreshOrderOnly}
        onSuccess={(res) => {
          setReceiptModalOpen(false);
          setStatusMessage(
            res.replayed
              ? `Delivery receipt confirmed (replayed safely, net ${formatKgDisplay(res.net_kg, { unit: true })}).`
              : `Delivery receipt posted: net ${formatKgDisplay(res.net_kg, { unit: true })}, variance ${formatKgDisplay(res.variance_kg, { unit: true, signed: true })}.`
          );
          void refreshAll();
        }}
      />

      <InspectionFormModal
        open={Boolean(inspectReceipt)}
        onClose={() => setInspectReceipt(null)}
        order={order}
        receipt={inspectReceipt}
        onRefreshOrder={refreshOrderOnly}
        onSuccess={(res) => {
          setInspectReceipt(null);
          setStatusMessage(
            `Inspection recorded (${res.result}): ${formatKgDisplay(res.accepted_kg, { unit: true })} accepted, ${formatKgDisplay(res.rejected_kg, { unit: true })} rejected.`
          );
          void refreshAll();
        }}
      />

      <CaseResolveModal
        open={Boolean(resolveCaseItem)}
        onClose={() => setResolveCaseItem(null)}
        order={order}
        caseItem={resolveCaseItem}
        onRefreshOrder={refreshOrderOnly}
        onSuccess={() => {
          setResolveCaseItem(null);
          setStatusMessage('Discrepancy case resolved. Order quantities remain unchanged.');
          void refreshAll();
        }}
      />

      <CloseOrderModal
        open={closeModalOpen}
        onClose={() => setCloseModalOpen(false)}
        order={order}
        onRefreshOrder={refreshOrderOnly}
        onSuccess={() => {
          setCloseModalOpen(false);
          setStatusMessage(`Purchase order ${order.number} is now closed and read-only.`);
          void refreshAll();
        }}
      />
    </div>
  );
}
