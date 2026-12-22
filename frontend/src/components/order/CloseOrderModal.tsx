import { AlertTriangle, CheckCircle2, Lock, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { formatKgDisplay } from '../../lib/decimal';
import { generateIdempotencyKey } from '../../lib/format';
import type { CloseOrderResponse, OrderDetail } from '../../lib/types';
import { ErrorSummary } from '../ErrorSummary';
import { Modal } from '../Modal';

interface CloseOrderModalProps {
  open: boolean;
  onClose: () => void;
  order: OrderDetail;
  onSuccess: (res: CloseOrderResponse) => void;
  onRefreshOrder: () => Promise<void>;
}

interface PendingAttempt {
  idempotencyKey: string;
  ifMatchVersion: number;
}

export function CloseOrderModal({
  open,
  onClose,
  order,
  onSuccess,
  onRefreshOrder,
}: CloseOrderModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (open) {
      setSubmitting(false);
      setApiError(null);
      setPendingAttempt(null);
      setStaleConflict(false);
      setConfirmed(false);
    }
  }, [open]);

  const canClose = order.allowed_actions.can_close_order && order.status === 'OPEN';

  const executeAttempt = async (attempt: PendingAttempt) => {
    setSubmitting(true);
    setApiError(null);
    try {
      const res = await api.closeOrder(order.id, attempt.idempotencyKey, attempt.ifMatchVersion);
      setPendingAttempt(null);
      setStaleConflict(false);
      onSuccess(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setApiError(err);
        if (err.isLostResponse) {
          setPendingAttempt(attempt);
        } else if (err.code === 'STALE_VERSION') {
          setPendingAttempt(null);
          setStaleConflict(true);
          setConfirmed(false);
          await onRefreshOrder();
        } else {
          setPendingAttempt(null);
          if (err.code === 'CLOSE_BLOCKED') {
            await onRefreshOrder();
          }
        }
      } else {
        setPendingAttempt(null);
        setApiError(
          new ApiError({
            status: 0,
            code: 'UNKNOWN_ERROR',
            message: 'Could not close purchase order. Please try again.',
          })
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = async () => {
    if (submitting) return;
    if (pendingAttempt) {
      await executeAttempt(pendingAttempt);
      return;
    }
    if (!canClose || !confirmed) return;
    await executeAttempt({
      idempotencyKey: generateIdempotencyKey(),
      ifMatchVersion: order.version,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Close purchase order · ${order.number}`}
      subtitle={`${order.supplier.name} · v${order.version}`}
      disableClose={submitting}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {/* Flat tonal closure checklist */}
        <dl className="grid grid-cols-3 divide-x divide-af-line border-y border-af-line bg-af-paper py-3 text-center text-xs">
          <div className="px-2">
            <dt className="text-af-muted">Outstanding</dt>
            <dd
              className={`mt-1 text-sm font-semibold tabular-nums ${
                order.outstanding_kg === '0.000' ? 'text-af-primary-ink' : 'text-af-error'
              }`}
            >
              {formatKgDisplay(order.outstanding_kg, { unit: true })}
            </dd>
          </div>
          <div className="px-2">
            <dt className="text-af-muted">Awaiting QA</dt>
            <dd
              className={`mt-1 text-sm font-semibold tabular-nums ${
                order.pending_kg === '0.000' ? 'text-af-primary-ink' : 'text-af-copper-ink'
              }`}
            >
              {formatKgDisplay(order.pending_kg, { unit: true })}
            </dd>
          </div>
          <div className="px-2">
            <dt className="text-af-muted">Open cases</dt>
            <dd
              className={`mt-1 text-sm font-semibold tabular-nums ${
                order.open_case_count === 0 ? 'text-af-primary-ink' : 'text-af-copper-ink'
              }`}
            >
              {order.open_case_count}
            </dd>
          </div>
        </dl>

        {apiError?.isLostResponse && pendingAttempt && (
          <ErrorSummary
            tone="warning"
            title="We could not confirm whether this saved."
            message="Retry the identical request below to safely reuse the same action key."
            requestId={apiError.requestId}
            actions={
              <button
                type="button"
                onClick={() => void executeAttempt(pendingAttempt)}
                disabled={submitting}
                className="af-btn-primary"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry identical request
              </button>
            }
          />
        )}

        {staleConflict && (
          <ErrorSummary
            tone="warning"
            title="Another user updated this order. Review the new balance before posting."
            message={`Latest version is v${order.version}. Confirm closure again below if still eligible.`}
            requestId={apiError?.requestId}
          />
        )}

        {apiError && !apiError.isLostResponse && apiError.code !== 'STALE_VERSION' && (
          <ErrorSummary
            title="Order could not be closed"
            message={apiError.message}
            requestId={apiError.requestId}
          />
        )}

        {order.blockers.length > 0 ? (
          <div role="status" className="af-note-copper border border-af-copper-border text-xs">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-af-ink">
              <AlertTriangle className="h-4 w-4 shrink-0 text-af-copper-ink" aria-hidden="true" />
              Closure is blocked until all requirements are met
            </div>
            <ul className="list-disc space-y-1 pl-5 text-af-ink">
              {order.blockers.map((blocker, idx) => (
                <li key={idx}>{blocker}</li>
              ))}
            </ul>
          </div>
        ) : canClose ? (
          <div className="space-y-3">
            <div className="af-note-primary flex items-start gap-2.5 border border-af-primary-border text-xs">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-af-primary-ink"
                aria-hidden="true"
              />
              <p className="text-af-ink">
                All closure checks passed. Once closed,{' '}
                <strong className="font-mono font-semibold">{order.number}</strong> remains
                searchable and permanently read-only. This action cannot be undone.
              </p>
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 border border-af-line bg-af-paper p-3 text-xs text-af-ink">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={submitting}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-af-control accent-af-primary"
              />
              <span>
                I confirm closing purchase order{' '}
                <strong className="font-mono font-semibold">{order.number}</strong> permanently as
                read-only.
              </span>
            </label>
          </div>
        ) : (
          <div className="border-y border-af-line bg-af-paper px-3 py-2.5 text-xs text-af-muted">
            This order cannot be closed under your current permissions or order status.
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-af-line pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="af-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleClose()}
            disabled={submitting || (!pendingAttempt && (!canClose || !confirmed))}
            className="af-btn-primary"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            {submitting
              ? 'Closing order…'
              : pendingAttempt
                ? 'Retry identical request'
                : 'Close purchase order'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
