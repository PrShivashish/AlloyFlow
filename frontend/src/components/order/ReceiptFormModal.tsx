import { AlertTriangle, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import {
  computeReceiptPreview,
  formatKgCanonical,
  formatKgDisplay,
  formatPctDisplay,
  parseKg,
} from '../../lib/decimal';
import {
  generateIdempotencyKey,
  isValidReference,
  normalizeReference,
} from '../../lib/format';
import { Link } from '../../lib/router';
import type { CreateReceiptPayload, CreateReceiptResponse, OrderDetail } from '../../lib/types';
import { ErrorSummary, type ErrorSummaryItem } from '../ErrorSummary';
import { Modal } from '../Modal';

interface ReceiptFormModalProps {
  open: boolean;
  onClose: () => void;
  order: OrderDetail;
  onSuccess: (res: CreateReceiptResponse) => void;
  onRefreshOrder: () => Promise<void>;
}

interface PendingAttempt {
  payload: CreateReceiptPayload;
  idempotencyKey: string;
  ifMatchVersion: number;
}

const FIELD_IDS = {
  challan: 'receipt-challan',
  ticket: 'receipt-ticket',
  lot: 'receipt-lot',
  declared_kg: 'receipt-declared',
  gross_kg: 'receipt-gross',
  tare_kg: 'receipt-tare',
} as const;

const FIELD_LABELS: Record<string, string> = {
  challan: 'Challan',
  ticket: 'Weighbridge ticket',
  lot: 'Lot',
  declared_kg: 'Declared kg',
  gross_kg: 'Gross kg',
  tare_kg: 'Tare kg',
};

export function ReceiptFormModal({
  open,
  onClose,
  order,
  onSuccess,
  onRefreshOrder,
}: ReceiptFormModalProps) {
  const [challan, setChallan] = useState('');
  const [ticket, setTicket] = useState('');
  const [lot, setLot] = useState('');
  const [declaredRaw, setDeclaredRaw] = useState('');
  const [grossRaw, setGrossRaw] = useState('');
  const [tareRaw, setTareRaw] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [summaryItems, setSummaryItems] = useState<ErrorSummaryItem[]>([]);
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [reviewedNewBalance, setReviewedNewBalance] = useState(false);
  const [baseVersion, setBaseVersion] = useState(order.version);

  useEffect(() => {
    if (open) {
      setChallan('');
      setTicket('');
      setLot('');
      setDeclaredRaw('');
      setGrossRaw('');
      setTareRaw('');
      setSubmitting(false);
      setFieldErrors({});
      setSummaryItems([]);
      setApiError(null);
      setPendingAttempt(null);
      setStaleConflict(false);
      setReviewedNewBalance(false);
      setBaseVersion(order.version);
    }
    // Reset only when modal opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const preview = useMemo(
    () =>
      computeReceiptPreview({
        declaredRaw,
        grossRaw,
        tareRaw,
        tolerancePct: order.tolerance_pct,
        receivableKg: order.receivable_kg,
      }),
    [declaredRaw, grossRaw, tareRaw, order.tolerance_pct, order.receivable_kg]
  );

  const validate = (): CreateReceiptPayload | null => {
    const errs: Record<string, string> = {};
    const items: ErrorSummaryItem[] = [];

    const normChallan = normalizeReference(challan);
    const normTicket = normalizeReference(ticket);
    const normLot = normalizeReference(lot);

    if (!isValidReference(normChallan)) {
      errs.challan = 'Use 1–48 characters: A–Z, 0–9, /, ., _, or -.';
    }
    if (!isValidReference(normTicket)) {
      errs.ticket = 'Use 1–48 characters: A–Z, 0–9, /, ., _, or -.';
    }
    if (!isValidReference(normLot)) {
      errs.lot = 'Use 1–48 characters: A–Z, 0–9, /, ., _, or -.';
    }

    const declaredMkg = parseKg(declaredRaw);
    const grossMkg = parseKg(grossRaw);
    const tareMkg = parseKg(tareRaw);

    if (declaredMkg === null || declaredMkg <= 0n) {
      errs.declared_kg = 'Enter a positive weight with up to 3 decimal places.';
    }
    if (grossMkg === null || grossMkg <= 0n) {
      errs.gross_kg = 'Enter a positive weight with up to 3 decimal places.';
    }
    if (tareMkg === null || tareMkg <= 0n) {
      errs.tare_kg = 'Enter a positive weight with up to 3 decimal places.';
    } else if (grossMkg !== null && grossMkg > 0n && tareMkg >= grossMkg) {
      errs.tare_kg = 'Tare must be less than gross. Check both ticket readings.';
    }

    for (const [k, msg] of Object.entries(errs)) {
      items.push({
        fieldId: FIELD_IDS[k as keyof typeof FIELD_IDS],
        label: FIELD_LABELS[k] ?? k,
        message: msg,
      });
    }

    setFieldErrors(errs);
    setSummaryItems(items);

    if (items.length > 0 || declaredMkg === null || grossMkg === null || tareMkg === null) {
      const firstKey = Object.keys(errs)[0] as keyof typeof FIELD_IDS | undefined;
      if (firstKey) {
        document.getElementById(FIELD_IDS[firstKey])?.focus();
      }
      return null;
    }

    return {
      challan: normChallan,
      ticket: normTicket,
      lot: normLot,
      declared_kg: formatKgCanonical(declaredMkg),
      gross_kg: formatKgCanonical(grossMkg),
      tare_kg: formatKgCanonical(tareMkg),
    };
  };

  const executeAttempt = async (attempt: PendingAttempt) => {
    setSubmitting(true);
    setApiError(null);
    setSummaryItems([]);
    setFieldErrors({});
    try {
      const res = await api.createReceipt(
        order.line_id,
        attempt.payload,
        attempt.idempotencyKey,
        attempt.ifMatchVersion
      );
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
          setReviewedNewBalance(false);
          await onRefreshOrder();
        } else if (err.code === 'CAPACITY_EXCEEDED') {
          setPendingAttempt(null);
          await onRefreshOrder();
        } else {
          setPendingAttempt(null);
          const nextFieldErrs: Record<string, string> = {};
          const nextItems: ErrorSummaryItem[] = [];
          for (const [k, messages] of Object.entries(err.fieldErrors)) {
            const firstMsg = messages[0];
            if (firstMsg) {
              nextFieldErrs[k] = firstMsg;
              nextItems.push({
                fieldId: FIELD_IDS[k as keyof typeof FIELD_IDS],
                label: FIELD_LABELS[k] ?? k,
                message: firstMsg,
              });
            }
          }
          setFieldErrors(nextFieldErrs);
          setSummaryItems(nextItems);
        }
      } else {
        setPendingAttempt(null);
        setApiError(
          new ApiError({
            status: 0,
            code: 'UNKNOWN_ERROR',
            message: 'Could not save delivery receipt. Please try again.',
          })
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (pendingAttempt) {
      await executeAttempt(pendingAttempt);
      return;
    }
    if (staleConflict && !reviewedNewBalance) {
      return;
    }
    const payload = validate();
    if (!payload) return;

    const versionToUse = staleConflict ? order.version : baseVersion;
    const attempt: PendingAttempt = {
      payload,
      idempotencyKey: generateIdempotencyKey(),
      ifMatchVersion: versionToUse,
    };
    await executeAttempt(attempt);
  };

  const duplicateOrderId =
    apiError?.code === 'DUPLICATE_TICKET' &&
    typeof apiError.details.existing_order_id === 'string'
      ? apiError.details.existing_order_id
      : null;
  const duplicateOrderNumber =
    apiError?.code === 'DUPLICATE_TICKET' &&
    typeof apiError.details.existing_order_number === 'string'
      ? apiError.details.existing_order_number
      : null;

  const isLockedForRetry = Boolean(pendingAttempt);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record delivery receipt"
      subtitle={`${order.number} · ${order.material.name} (${order.material.grade}) · Spec ${order.material.spec_ref} r${order.material.spec_revision}`}
      disableClose={submitting}
      maxWidthClass="max-w-2xl"
    >
      {/* Flat tonal balance strip */}
      <dl className="mb-4 grid grid-cols-2 gap-3 border-y border-af-line bg-af-paper px-3 py-2.5 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-af-muted">Available to receive</dt>
          <dd className="mt-0.5 text-sm font-semibold text-af-primary-ink tabular-nums">
            {formatKgDisplay(order.receivable_kg, { unit: true })}
          </dd>
        </div>
        <div>
          <dt className="text-af-muted">Tolerance</dt>
          <dd className="mt-0.5 text-sm font-semibold text-af-ink tabular-nums">
            ±{formatPctDisplay(order.tolerance_pct)}
          </dd>
        </div>
        <div>
          <dt className="text-af-muted">Order version</dt>
          <dd className="mt-0.5 font-mono text-sm font-semibold text-af-ink tabular-nums">
            v{order.version}
          </dd>
        </div>
      </dl>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {apiError?.isLostResponse && pendingAttempt && (
          <ErrorSummary
            tone="warning"
            title="We could not confirm whether this saved."
            message="The connection was interrupted or the server is busy. Retry the identical request below to safely reuse the same action key without creating a duplicate receipt. If you reload, check existing tickets and history first."
            requestId={apiError.requestId}
            actions={
              <>
                <button
                  type="button"
                  onClick={() => void executeAttempt(pendingAttempt)}
                  disabled={submitting}
                  className="af-btn-primary"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Retry identical request
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onRefreshOrder();
                    setPendingAttempt(null);
                    setApiError(null);
                  }}
                  disabled={submitting}
                  className="af-btn-secondary"
                >
                  Check latest order instead
                </button>
              </>
            }
          />
        )}

        {staleConflict && (
          <ErrorSummary
            tone="warning"
            title="Another user updated this order. Review the new balance before posting."
            message={`Latest version is v${order.version}. Available capacity is now ${formatKgDisplay(order.receivable_kg, { unit: true })}. Your entries have been kept below.`}
            requestId={apiError?.requestId}
          />
        )}

        {apiError && !apiError.isLostResponse && apiError.code !== 'STALE_VERSION' && (
          <ErrorSummary
            title={
              apiError.code === 'DUPLICATE_TICKET'
                ? 'This ticket has already been recorded at this plant.'
                : apiError.code === 'CAPACITY_EXCEEDED'
                  ? 'Delivery exceeds available order capacity'
                  : 'Could not record delivery'
            }
            message={apiError.message}
            items={summaryItems}
            requestId={apiError.requestId}
            actions={
              duplicateOrderId ? (
                <Link
                  to={`/app/orders/${duplicateOrderId}`}
                  onClick={onClose}
                  className="af-btn-secondary"
                >
                  View existing order {duplicateOrderNumber ?? ''}
                </Link>
              ) : undefined
            }
          />
        )}

        {!apiError && summaryItems.length > 0 && <ErrorSummary items={summaryItems} />}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={FIELD_IDS.challan} className="af-label">
              Challan reference <span className="text-af-error">*</span>
            </label>
            <input
              id={FIELD_IDS.challan}
              type="text"
              value={challan}
              disabled={submitting || isLockedForRetry}
              onChange={(e) => setChallan(e.target.value)}
              placeholder="DC-701"
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.challan)}
              aria-describedby={fieldErrors.challan ? 'err-challan' : undefined}
              className="af-input font-mono"
            />
            {fieldErrors.challan && (
              <p id="err-challan" className="mt-1 text-xs text-af-error">
                {fieldErrors.challan}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={FIELD_IDS.ticket} className="af-label">
              Weighbridge ticket <span className="text-af-error">*</span>
            </label>
            <input
              id={FIELD_IDS.ticket}
              type="text"
              value={ticket}
              disabled={submitting || isLockedForRetry}
              onChange={(e) => setTicket(e.target.value)}
              placeholder="WB-501"
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.ticket)}
              aria-describedby={fieldErrors.ticket ? 'err-ticket' : undefined}
              className="af-input font-mono"
            />
            {fieldErrors.ticket && (
              <p id="err-ticket" className="mt-1 text-xs text-af-error">
                {fieldErrors.ticket}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={FIELD_IDS.lot} className="af-label">
              Lot reference <span className="text-af-error">*</span>
            </label>
            <input
              id={FIELD_IDS.lot}
              type="text"
              value={lot}
              disabled={submitting || isLockedForRetry}
              onChange={(e) => setLot(e.target.value)}
              placeholder="L-71"
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.lot)}
              aria-describedby={fieldErrors.lot ? 'err-lot' : undefined}
              className="af-input font-mono"
            />
            {fieldErrors.lot && (
              <p id="err-lot" className="mt-1 text-xs text-af-error">
                {fieldErrors.lot}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={FIELD_IDS.declared_kg} className="af-label">
              Declared (kg) <span className="text-af-error">*</span>
            </label>
            <div className="flex items-stretch">
              <input
                id={FIELD_IDS.declared_kg}
                type="text"
                inputMode="decimal"
                value={declaredRaw}
                disabled={submitting || isLockedForRetry}
                onChange={(e) => setDeclaredRaw(e.target.value)}
                placeholder="6000.000"
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.declared_kg)}
                aria-describedby={fieldErrors.declared_kg ? 'err-declared' : undefined}
                className="af-input rounded-r-none border-r-0 text-right font-mono tabular-nums"
              />
              <span
                aria-hidden="true"
                className="inline-flex items-center rounded-r-control border border-af-control bg-af-paper px-2.5 text-xs font-medium text-af-muted"
              >
                kg
              </span>
            </div>
            {fieldErrors.declared_kg && (
              <p id="err-declared" className="mt-1 text-xs text-af-error">
                {fieldErrors.declared_kg}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={FIELD_IDS.gross_kg} className="af-label">
              Loaded gross (kg) <span className="text-af-error">*</span>
            </label>
            <div className="flex items-stretch">
              <input
                id={FIELD_IDS.gross_kg}
                type="text"
                inputMode="decimal"
                value={grossRaw}
                disabled={submitting || isLockedForRetry}
                onChange={(e) => setGrossRaw(e.target.value)}
                placeholder="23940.000"
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.gross_kg)}
                aria-describedby={fieldErrors.gross_kg ? 'err-gross' : undefined}
                className="af-input rounded-r-none border-r-0 text-right font-mono tabular-nums"
              />
              <span
                aria-hidden="true"
                className="inline-flex items-center rounded-r-control border border-af-control bg-af-paper px-2.5 text-xs font-medium text-af-muted"
              >
                kg
              </span>
            </div>
            {fieldErrors.gross_kg && (
              <p id="err-gross" className="mt-1 text-xs text-af-error">
                {fieldErrors.gross_kg}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={FIELD_IDS.tare_kg} className="af-label">
              Empty tare (kg) <span className="text-af-error">*</span>
            </label>
            <div className="flex items-stretch">
              <input
                id={FIELD_IDS.tare_kg}
                type="text"
                inputMode="decimal"
                value={tareRaw}
                disabled={submitting || isLockedForRetry}
                onChange={(e) => setTareRaw(e.target.value)}
                placeholder="18000.000"
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.tare_kg)}
                aria-describedby={fieldErrors.tare_kg ? 'err-tare' : undefined}
                className="af-input rounded-r-none border-r-0 text-right font-mono tabular-nums"
              />
              <span
                aria-hidden="true"
                className="inline-flex items-center rounded-r-control border border-af-control bg-af-paper px-2.5 text-xs font-medium text-af-muted"
              >
                kg
              </span>
            </div>
            {fieldErrors.tare_kg && (
              <p id="err-tare" className="mt-1 text-xs text-af-error">
                {fieldErrors.tare_kg}
              </p>
            )}
          </div>
        </div>

        {/* Live exact BigInt preview strip */}
        {preview ? (
          <div
            className={`text-xs ${
              preview.exceedsCapacity
                ? 'af-note-error border border-af-error-border'
                : preview.likelyWeightCase
                  ? 'af-note-copper border border-af-copper-border'
                  : 'af-note-primary border border-af-primary-border'
            }`}
          >
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-af-ink">
              {preview.exceedsCapacity ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-af-error" aria-hidden="true" />
                  <span>Likely capacity block</span>
                </>
              ) : preview.likelyWeightCase ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-af-copper-ink" aria-hidden="true" />
                  <span>Outside tolerance — likely opens a weight variance case</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-af-primary-ink" aria-hidden="true" />
                  <span>Within tolerance and available capacity</span>
                </>
              )}
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              <div>
                <dt className="text-af-muted">Net (G − T)</dt>
                <dd className="font-semibold text-af-ink tabular-nums">
                  {formatKgDisplay(preview.netMkg, { unit: true })}
                </dd>
              </div>
              <div>
                <dt className="text-af-muted">Variance (N − D)</dt>
                <dd className="font-semibold text-af-ink tabular-nums">
                  {formatKgDisplay(preview.varianceMkg, { unit: true, signed: true })}
                </dd>
              </div>
              <div>
                <dt className="text-af-muted">Allowed tolerance</dt>
                <dd className="font-medium text-af-ink tabular-nums">
                  ±{preview.allowedToleranceDisplay}
                </dd>
              </div>
              <div>
                <dt className="text-af-muted">
                  {preview.exceedsCapacity ? 'Exceeds by' : 'Remaining capacity'}
                </dt>
                <dd className="font-semibold text-af-ink tabular-nums">
                  {preview.exceedsCapacity
                    ? formatKgDisplay(preview.excessMkg, { unit: true })
                    : formatKgDisplay(preview.remainingAfterMkg, { unit: true })}
                </dd>
              </div>
            </dl>
            <p className="mt-2 flex items-center gap-1 text-af-muted">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Preview only. Server recomputes all weights, tolerance checks, and capacity authoritatively.
            </p>
          </div>
        ) : (
          <div className="border-y border-af-line bg-af-paper px-3 py-2.5 text-xs text-af-muted">
            Enter declared, gross, and tare weights (up to 3 decimal places) to preview net weight, signed variance, and capacity check.
          </div>
        )}

        {staleConflict && (
          <label className="af-note-copper flex cursor-pointer items-start gap-2.5 border border-af-copper-border text-xs">
            <input
              type="checkbox"
              checked={reviewedNewBalance}
              onChange={(e) => setReviewedNewBalance(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-af-control accent-af-primary"
            />
            <span className="text-af-ink">
              I reviewed the updated balance (<span className="font-mono">v{order.version}</span>,{' '}
              <span className="tabular-nums font-semibold">
                {formatKgDisplay(order.receivable_kg, { unit: true })}
              </span>{' '}
              available to receive) and confirm posting this delivery receipt.
            </span>
          </label>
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
            type="submit"
            disabled={submitting || (staleConflict && !reviewedNewBalance)}
            className="af-btn-primary"
          >
            {submitting
              ? 'Posting receipt…'
              : pendingAttempt
                ? 'Retry identical request'
                : 'Post delivery receipt'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
