import { formatKgDisplay } from '../../lib/decimal';
import { AUDIT_ACTION_LABELS, formatDateTimeIST } from '../../lib/format';
import type { AuditEvent, QuantitySnapshot } from '../../lib/types';
import { RoleBadge } from '../Badge';
import { ErrorSummary } from '../ErrorSummary';
import { PaginationControls } from '../PaginationControls';

interface AuditTimelineProps {
  events: AuditEvent[];
  timezone: string;
  loading?: boolean;
  isFetching?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  totalCount?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (nextPage: number) => void;
}

const SNAPSHOT_FIELDS: Array<{ key: keyof QuantitySnapshot; label: string }> = [
  { key: 'received_kg', label: 'Received' },
  { key: 'accepted_kg', label: 'Accepted' },
  { key: 'pending_kg', label: 'Awaiting QA' },
  { key: 'rejected_kg', label: 'Rejected' },
  { key: 'outstanding_kg', label: 'Outstanding' },
  { key: 'receivable_kg', label: 'Receivable' },
];

export function AuditTimeline({
  events,
  timezone,
  loading = false,
  isFetching = false,
  error = null,
  onRetry,
  totalCount,
  page = 1,
  pageSize = 25,
  onPageChange,
}: AuditTimelineProps) {
  const ordered = [...events].sort((a, b) => a.version - b.version);
  const displayTotal = totalCount ?? ordered.length;

  return (
    <section aria-labelledby="history-heading" className="af-panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-af-line bg-af-card px-4 py-3.5 sm:px-6">
        <h2
          id="history-heading"
          className="text-base font-semibold tracking-tight text-af-ink"
        >
          Audit history
        </h2>
        <span className="text-xs text-af-muted tabular-nums">
          {displayTotal} {displayTotal === 1 ? 'event' : 'events'}
        </span>
      </div>

      {error ? (
        <div className="p-4 sm:p-6">
          <ErrorSummary
            title="Could not load audit history"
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
            <div key={i} className="space-y-2 py-4">
              <div className="af-skeleton h-4 w-48" />
              <div className="af-skeleton h-3 w-64 max-w-full" />
            </div>
          ))}
        </div>
      ) : ordered.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-af-muted sm:px-6">
          No audit events recorded yet.
        </div>
      ) : (
        <ol className="divide-y divide-af-line">
          {ordered.map((evt) => {
            const beforeMap = evt.before_quantities ?? {};
            const afterMap = evt.after_quantities ?? {};
            const hasBefore = Object.keys(beforeMap).length > 0;
            const changed = SNAPSHOT_FIELDS.filter(
              (f) =>
                afterMap[f.key] !== undefined &&
                beforeMap[f.key] !== afterMap[f.key] &&
                (hasBefore || afterMap[f.key] !== '0.000')
            );
            return (
              <li key={evt.id} className="bg-af-card px-4 py-4 sm:px-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-ticket border border-af-line bg-af-paper px-1.5 py-0.5 font-mono text-xs font-semibold text-af-ink tabular-nums">
                        v{evt.version}
                      </span>
                      <span className="text-sm font-semibold text-af-ink">
                        {AUDIT_ACTION_LABELS[evt.action] ?? evt.action}
                      </span>
                      <RoleBadge role={evt.role} />
                      {evt.reference && (
                        <span className="break-all font-mono text-xs font-medium text-af-muted">
                          {evt.reference}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-af-muted">
                      <span className="break-words">{evt.actor_label}</span>
                      <span className="tabular-nums">
                        {formatDateTimeIST(evt.created_at, timezone)}
                      </span>
                    </div>
                  </div>

                  {evt.related_case_ids.length > 0 && (
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      {evt.related_case_ids.map((cid, idx) => (
                        <span
                          key={cid}
                          className="rounded-ticket border border-af-copper-border bg-af-copper-soft px-2 py-0.5 font-mono text-xs font-medium text-af-copper-ink tabular-nums"
                        >
                          Case #{idx + 1} · {cid.slice(0, 6)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {changed.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-af-rule-subtle pt-2.5 text-xs tabular-nums">
                    {changed.map((f) => {
                      const beforeVal = beforeMap[f.key];
                      const afterVal = afterMap[f.key];
                      return (
                        <div key={f.key} className="text-af-muted">
                          <span>{f.label}: </span>
                          {beforeVal !== undefined && (
                            <>
                              <span className="text-af-faint">
                                {formatKgDisplay(beforeVal)}
                              </span>
                              <span className="mx-1 text-af-faint" aria-hidden="true">
                                →
                              </span>
                            </>
                          )}
                          <span className="font-semibold text-af-ink">
                            {formatKgDisplay(afterVal, { unit: true })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {evt.request_id && (
                  <details className="mt-2">
                    <summary className="cursor-pointer select-none text-xs text-af-faint hover:text-af-muted">
                      Request trace
                    </summary>
                    <p className="mt-1 break-all font-mono text-xs text-af-muted">
                      {evt.request_id}
                    </p>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {!error && !loading && onPageChange && (
        <PaginationControls
          page={page}
          pageSize={pageSize}
          totalCount={displayTotal}
          onPageChange={onPageChange}
          loading={isFetching}
          ariaLabel="Audit history pagination"
        />
      )}
    </section>
  );
}
