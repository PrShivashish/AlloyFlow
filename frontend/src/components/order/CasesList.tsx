import { CheckCircle2, FileCheck2 } from 'lucide-react';
import { formatKgDisplay } from '../../lib/decimal';
import { formatDateTimeIST } from '../../lib/format';
import type { CaseItem } from '../../lib/types';
import { CaseKindBadge, CaseStatusBadge } from '../Badge';
import { ErrorSummary } from '../ErrorSummary';
import { PaginationControls } from '../PaginationControls';

interface CasesListProps {
  cases: CaseItem[];
  timezone: string;
  canResolveCase: boolean;
  onResolve: (item: CaseItem) => void;
  loading?: boolean;
  isFetching?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  openCaseCount?: number;
  totalCount?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (nextPage: number) => void;
}

export function CasesList({
  cases,
  timezone,
  canResolveCase,
  onResolve,
  loading = false,
  isFetching = false,
  error = null,
  onRetry,
  openCaseCount,
  totalCount,
  page = 1,
  pageSize = 25,
  onPageChange,
}: CasesListProps) {
  const openCount = openCaseCount ?? cases.filter((c) => c.status === 'OPEN').length;
  const displayTotal = totalCount ?? cases.length;

  return (
    <section aria-labelledby="cases-heading" className="af-panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-af-line bg-af-card px-4 py-3.5 sm:px-6">
        <h2
          id="cases-heading"
          className="text-base font-semibold tracking-tight text-af-ink"
        >
          Discrepancy cases
        </h2>
        <span className="text-xs text-af-muted tabular-nums">
          <span
            className={
              openCount > 0 ? 'font-semibold text-af-copper-ink' : 'text-af-muted'
            }
          >
            {openCount} open
          </span>{' '}
          · {displayTotal} total
        </span>
      </div>

      {error ? (
        <div className="p-4 sm:p-6">
          <ErrorSummary
            title="Could not load discrepancy cases"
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
          <div className="space-y-2 py-4">
            <div className="af-skeleton h-4 w-40" />
            <div className="af-skeleton h-3 w-72 max-w-full" />
          </div>
        </div>
      ) : cases.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-af-muted sm:px-6">
          No discrepancy cases on this purchase order.
        </div>
      ) : (
        <ul className="divide-y divide-af-line">
          {cases.map((c) => {
            const allowResolve = canResolveCase && c.status === 'OPEN' && c.is_owner;
            return (
              <li key={c.id} className="bg-af-card px-4 py-4 sm:px-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CaseKindBadge kind={c.kind} />
                      <CaseStatusBadge status={c.status} />
                      <span className="break-words font-mono text-xs text-af-muted">
                        {c.ticket} · {c.challan} · Lot {c.lot}
                      </span>
                    </div>

                    <p className="break-words text-sm font-semibold text-af-ink">
                      {c.label}
                    </p>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-af-muted">
                      <span>
                        Affected:{' '}
                        <strong className="font-semibold text-af-ink tabular-nums">
                          {formatKgDisplay(c.affected_kg, {
                            unit: true,
                            signed: c.kind === 'WEIGHT',
                          })}
                        </strong>
                      </span>
                      <span>
                        Source ref:{' '}
                        <span className="break-all font-mono font-medium text-af-ink">
                          {c.evidence_ref_source}
                        </span>
                      </span>
                      <span className="break-words">Owner: {c.owner_label}</span>
                      <span className="tabular-nums">
                        Opened {formatDateTimeIST(c.opened_at, timezone)}
                      </span>
                    </div>

                    {c.status === 'RESOLVED' && (
                      <div className="af-note-primary mt-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-af-ink">
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0 text-af-primary-ink"
                            aria-hidden="true"
                          />
                          <span>{c.outcome_label ?? c.outcome}</span>
                          {c.resolution_evidence_ref && (
                            <span className="break-all font-mono text-af-primary-ink">
                              ({c.resolution_evidence_ref})
                            </span>
                          )}
                        </div>
                        {c.resolution_note && (
                          <p className="mt-1 break-words text-af-ink">
                            {c.resolution_note}
                          </p>
                        )}
                        <p className="mt-1 text-af-muted tabular-nums">
                          Resolved by {c.resolver_label ?? c.owner_label}
                          {c.resolved_at
                            ? ` · ${formatDateTimeIST(c.resolved_at, timezone)}`
                            : ''}
                        </p>
                      </div>
                    )}
                  </div>

                  {allowResolve && (
                    <div className="shrink-0">
                      <button
                        type="button"
                        onClick={() => onResolve(c)}
                        className="af-btn-secondary w-full sm:w-auto"
                      >
                        <FileCheck2
                          className="h-4 w-4 text-af-primary"
                          aria-hidden="true"
                        />
                        Resolve case
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!error && !loading && onPageChange && (
        <PaginationControls
          page={page}
          pageSize={pageSize}
          totalCount={displayTotal}
          onPageChange={onPageChange}
          loading={isFetching}
          ariaLabel="Discrepancy cases pagination"
        />
      )}
    </section>
  );
}
