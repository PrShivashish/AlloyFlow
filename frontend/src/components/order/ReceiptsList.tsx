import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
} from 'lucide-react';
import { useState } from 'react';
import { formatKgDisplay } from '../../lib/decimal';
import { formatDateTimeIST } from '../../lib/format';
import type { ReceiptItem } from '../../lib/types';
import { CaseKindBadge, CaseStatusBadge, ReceiptResultBadge } from '../Badge';
import { ErrorSummary } from '../ErrorSummary';
import { PaginationControls } from '../PaginationControls';

interface ReceiptsListProps {
  receipts: ReceiptItem[];
  timezone: string;
  canInspect: boolean;
  onInspect: (receipt: ReceiptItem) => void;
  loading?: boolean;
  isFetching?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  totalCount?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (nextPage: number) => void;
}

export function ReceiptsList({
  receipts,
  timezone,
  canInspect,
  onInspect,
  loading = false,
  isFetching = false,
  error = null,
  onRetry,
  totalCount,
  page = 1,
  pageSize = 25,
  onPageChange,
}: ReceiptsListProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const displayTotal = totalCount ?? receipts.length;

  const toggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <section aria-labelledby="receipts-heading" className="af-panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-af-line bg-af-card px-4 py-3.5 sm:px-6">
        <h2
          id="receipts-heading"
          className="text-base font-semibold tracking-tight text-af-ink"
        >
          Deliveries &amp; inspections
        </h2>
        <span className="text-xs text-af-muted tabular-nums">
          {displayTotal} {displayTotal === 1 ? 'ticket' : 'tickets'}
        </span>
      </div>

      {error ? (
        <div className="p-4 sm:p-6">
          <ErrorSummary
            title="Could not load delivery receipts"
            message={error.message || 'An unexpected error occurred.'}
            autoFocus={false}
            actions={
              onRetry ? (
                <button type="button" onClick={onRetry} className="af-btn-danger">
                  Retry
                </button>
              ) : undefined
            }
          />
        </div>
      ) : loading ? (
        <div className="divide-y divide-af-line px-4 sm:px-6">
          {[0, 1].map((i) => (
            <div key={i} className="flex justify-between gap-4 py-4">
              <div className="space-y-2">
                <div className="af-skeleton h-4 w-28" />
                <div className="af-skeleton h-3 w-44" />
              </div>
              <div className="af-skeleton h-5 w-20" />
            </div>
          ))}
        </div>
      ) : receipts.length === 0 ? (
        <div className="px-4 py-10 text-center text-sm text-af-muted sm:px-6">
          No weighbridge receipts have been recorded for this order yet.
        </div>
      ) : (
        <>
          {/* Desktop flat hairline table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-af-line bg-af-paper text-xs font-medium text-af-muted">
                <tr>
                  <th scope="col" className="py-3 pl-6 pr-3">
                    Ticket
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Challan / lot
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Declared
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Net
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Variance
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Inspection
                  </th>
                  <th scope="col" className="py-3 pl-3 pr-6 text-right">
                    Evidence
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-af-line">
                {receipts.map((receipt) => {
                  const isOpen = expandedIds.has(receipt.id);
                  return (
                    <ReceiptTableRow
                      key={receipt.id}
                      receipt={receipt}
                      isOpen={isOpen}
                      onToggle={() => toggle(receipt.id)}
                      timezone={timezone}
                      canInspect={canInspect}
                      onInspect={onInspect}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked hairline rows (360px safe, zero nested cards) */}
          <ul className="divide-y divide-af-line md:hidden">
            {receipts.map((receipt) => {
              const isOpen = expandedIds.has(receipt.id);
              return (
                <li key={receipt.id} className="bg-af-card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="break-words font-mono text-sm font-semibold text-af-ink">
                        {receipt.ticket}
                      </div>
                      <div className="mt-0.5 break-words text-xs text-af-muted">
                        <span className="font-mono">{receipt.challan}</span> · Lot{' '}
                        <span className="font-mono">{receipt.lot}</span>
                      </div>
                    </div>
                    <ReceiptResultBadge result={receipt.result} />
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-af-rule-subtle pt-3 text-xs sm:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-af-muted">Declared</dt>
                      <dd className="mt-0.5 font-medium text-af-ink tabular-nums">
                        {formatKgDisplay(receipt.declared_kg, { unit: true })}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-af-muted">Net</dt>
                      <dd className="mt-0.5 font-semibold text-af-ink tabular-nums">
                        {formatKgDisplay(receipt.net_kg, { unit: true })}
                      </dd>
                    </div>
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <dt className="text-af-muted">Variance</dt>
                      <dd
                        className={`mt-0.5 font-semibold tabular-nums ${
                          receipt.within_tolerance
                            ? 'text-af-primary-ink'
                            : 'text-af-copper-ink'
                        }`}
                      >
                        {formatKgDisplay(receipt.variance_kg, { unit: true, signed: true })}
                      </dd>
                    </div>
                  </dl>

                  {receipt.cases.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {receipt.cases.map((c) => (
                        <div key={c.id} className="flex items-center gap-1">
                          <CaseKindBadge kind={c.kind} />
                          <CaseStatusBadge status={c.status} />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {canInspect && receipt.result === 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => onInspect(receipt)}
                        className="af-btn-primary min-h-[36px] px-3 py-1.5 text-xs"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Inspect load
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggle(receipt.id)}
                      aria-expanded={isOpen}
                      className="af-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                    >
                      {isOpen ? 'Hide details' : 'Show details'}
                      {isOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="mt-3 border-t border-af-line bg-af-paper p-3">
                      <ReceiptEvidenceDetail receipt={receipt} timezone={timezone} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {!error && !loading && onPageChange && (
        <PaginationControls
          page={page}
          pageSize={pageSize}
          totalCount={displayTotal}
          onPageChange={onPageChange}
          loading={isFetching}
          ariaLabel="Delivery receipts pagination"
        />
      )}
    </section>
  );
}

function ReceiptTableRow({
  receipt,
  isOpen,
  onToggle,
  timezone,
  canInspect,
  onInspect,
}: {
  receipt: ReceiptItem;
  isOpen: boolean;
  onToggle: () => void;
  timezone: string;
  canInspect: boolean;
  onInspect: (receipt: ReceiptItem) => void;
}) {
  return (
    <>
      <tr className="af-interactive-row align-top transition-colors">
        <td className="py-3.5 pl-6 pr-3">
          <div className="break-words font-mono font-semibold text-af-ink">
            {receipt.ticket}
          </div>
          <div className="mt-0.5 text-xs text-af-faint tabular-nums">
            {formatDateTimeIST(receipt.created_at, timezone)}
          </div>
        </td>
        <td className="px-3 py-3.5">
          <div className="break-words font-mono text-xs font-medium text-af-ink">
            {receipt.challan}
          </div>
          <div className="mt-0.5 text-xs text-af-muted">
            Lot <span className="font-mono">{receipt.lot}</span>
          </div>
        </td>
        <td className="whitespace-nowrap px-3 py-3.5 text-right text-af-muted tabular-nums">
          {formatKgDisplay(receipt.declared_kg, { unit: true })}
        </td>
        <td className="whitespace-nowrap px-3 py-3.5 text-right font-semibold text-af-ink tabular-nums">
          {formatKgDisplay(receipt.net_kg, { unit: true })}
        </td>
        <td className="whitespace-nowrap px-3 py-3.5 text-right">
          <div
            className={`font-semibold tabular-nums ${
              receipt.within_tolerance ? 'text-af-primary-ink' : 'text-af-copper-ink'
            }`}
          >
            {formatKgDisplay(receipt.variance_kg, { unit: true, signed: true })}
          </div>
          <div className="mt-0.5 flex items-center justify-end gap-1 text-xs">
            {receipt.within_tolerance ? (
              <span className="inline-flex items-center gap-0.5 text-af-primary-ink">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                In tolerance
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 text-af-copper-ink tabular-nums">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                ±{formatKgDisplay(receipt.allowed_variance_kg, { unit: true })}
              </span>
            )}
          </div>
        </td>
        <td className="px-3 py-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <ReceiptResultBadge result={receipt.result} />
            {receipt.cases.length > 0 && (
              <span className="text-xs font-medium text-af-copper-ink tabular-nums">
                {receipt.cases.length} {receipt.cases.length === 1 ? 'case' : 'cases'}
              </span>
            )}
          </div>
          {receipt.inspection && (
            <div className="mt-1 space-y-0.5 text-xs text-af-muted tabular-nums">
              <div>
                Ref <span className="font-mono text-af-ink">{receipt.inspection.evidence_ref}</span>
              </div>
              <div>
                A: {formatKgDisplay(receipt.inspection.accepted_kg)} / R:{' '}
                {formatKgDisplay(receipt.inspection.rejected_kg)} kg
              </div>
            </div>
          )}
        </td>
        <td className="py-3.5 pl-3 pr-6 text-right">
          <div className="flex items-center justify-end gap-2">
            {canInspect && receipt.result === 'PENDING' && (
              <button
                type="button"
                onClick={() => onInspect(receipt)}
                className="af-btn-primary min-h-[34px] px-3 py-1 text-xs"
              >
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Inspect
              </button>
            )}
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={isOpen}
              className="af-btn-secondary min-h-[34px] px-2.5 py-1 text-xs"
            >
              {isOpen ? 'Hide' : 'Details'}
              {isOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </td>
      </tr>
      {isOpen && (
        <tr className="bg-af-paper">
          <td colSpan={7} className="px-6 py-4">
            <ReceiptEvidenceDetail receipt={receipt} timezone={timezone} />
          </td>
        </tr>
      )}
    </>
  );
}

function ReceiptEvidenceDetail({
  receipt,
  timezone,
}: {
  receipt: ReceiptItem;
  timezone: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
      {/* Weighbridge readings (flat column with hairline divider on desktop) */}
      <div>
        <h3 className="text-xs font-semibold text-af-ink">Weighbridge readings</h3>
        <dl className="mt-2 space-y-1.5 border-t border-af-line pt-2 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-af-muted">Gross (G)</dt>
            <dd className="font-medium text-af-ink tabular-nums">
              {formatKgDisplay(receipt.gross_kg, { unit: true })}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-af-muted">Tare (T)</dt>
            <dd className="font-medium text-af-ink tabular-nums">
              {formatKgDisplay(receipt.tare_kg, { unit: true })}
            </dd>
          </div>
          <div className="flex justify-between gap-2 border-t border-af-rule-subtle pt-1.5">
            <dt className="font-medium text-af-ink">Net (G − T)</dt>
            <dd className="font-semibold text-af-ink tabular-nums">
              {formatKgDisplay(receipt.net_kg, { unit: true })}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-af-muted">Allowed tolerance</dt>
            <dd className="text-af-ink tabular-nums">
              ±{formatKgDisplay(receipt.allowed_variance_kg, { unit: true })}
            </dd>
          </div>
          <div className="flex justify-between gap-2 pt-1">
            <dt className="text-af-muted">Recorded by</dt>
            <dd className="break-words text-right text-af-ink">
              {receipt.recorded_by_label}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-af-muted">Recorded at</dt>
            <dd className="text-right text-af-ink tabular-nums">
              {formatDateTimeIST(receipt.created_at, timezone)}
            </dd>
          </div>
        </dl>
      </div>

      {/* QA inspection */}
      <div className="border-t border-af-line pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
        <h3 className="text-xs font-semibold text-af-ink">QA inspection</h3>
        {receipt.inspection ? (
          <dl className="mt-2 space-y-1.5 border-t border-af-line pt-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-af-muted">Evidence ref</dt>
              <dd className="break-all font-mono font-semibold text-af-ink">
                {receipt.inspection.evidence_ref}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-af-muted">Accepted</dt>
              <dd className="font-semibold text-af-primary-ink tabular-nums">
                {formatKgDisplay(receipt.inspection.accepted_kg, { unit: true })}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-af-muted">Rejected</dt>
              <dd className="font-semibold text-af-error tabular-nums">
                {formatKgDisplay(receipt.inspection.rejected_kg, { unit: true })}
              </dd>
            </div>
            {receipt.inspection.rejection_label && (
              <div className="flex justify-between gap-2">
                <dt className="text-af-muted">Rejection code</dt>
                <dd className="text-right font-medium text-af-error">
                  {receipt.inspection.rejection_label}
                </dd>
              </div>
            )}
            <div className="border-t border-af-rule-subtle pt-1.5">
              <dt className="text-af-muted">Inspector note</dt>
              <dd className="mt-0.5 break-words text-af-ink">
                {receipt.inspection.note || '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-2 pt-1">
              <dt className="text-af-muted">Inspector</dt>
              <dd className="break-words text-right text-af-ink">
                {receipt.inspection.inspector_label}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-af-muted">Inspected at</dt>
              <dd className="text-right text-af-ink tabular-nums">
                {formatDateTimeIST(receipt.inspection.created_at, timezone)}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-2 border-t border-af-line pt-2 text-xs text-af-muted">
            Awaiting QA inspection. This receipt remains pending until evidence is verified.
          </p>
        )}
      </div>

      {/* Linked cases */}
      <div className="border-t border-af-line pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
        <h3 className="text-xs font-semibold text-af-ink">Linked discrepancy cases</h3>
        {receipt.cases.length === 0 ? (
          <p className="mt-2 border-t border-af-line pt-2 text-xs text-af-muted">
            No discrepancy cases opened by this receipt.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-af-rule-subtle border-t border-af-line">
            {receipt.cases.map((c) => (
              <li key={c.id} className="py-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <CaseKindBadge kind={c.kind} />
                  <CaseStatusBadge status={c.status} />
                </div>
                <div className="mt-1 break-words font-medium text-af-ink">
                  {c.label}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
