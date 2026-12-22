import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import {
  computeInspectionPreview,
  formatKgCanonical,
  formatKgDisplay,
  parseKg,
} from '../../lib/decimal';
import {
  generateIdempotencyKey,
  isValidReference,
  normalizeReference,
  REJECTION_OPTIONS,
} from '../../lib/format';
import type {
  CreateInspectionPayload,
  CreateInspectionResponse,
  OrderDetail,
  ReceiptItem,
  RejectionCode,
} from '../../lib/types';
import { ErrorSummary, type ErrorSummaryItem } from '../ErrorSummary';
import { Modal } from '../Modal';

interface InspectionFormModalProps {
  open: boolean;
  onClose: () => void;
  order: OrderDetail;
  receipt: ReceiptItem | null;
  onSuccess: (res: CreateInspectionResponse) => void;
  onRefreshOrder: () => Promise<void>;
}

interface PendingAttempt {
  receiptId: string;
  payload: CreateInspectionPayload;
  idempotencyKey: string;
  ifMatchVersion: number;
}

export function InspectionFormModal({
  open,
  onClose,
  order,
  receipt,
  onSuccess,
  onRefreshOrder,
}: InspectionFormModalProps) {
  const [evidenceRef, setEvidenceRef] = useState('');
  const [acceptedRaw, setAcceptedRaw] = useState('');
  const [rejectionCode, setRejectionCode] = useState<RejectionCode | ''>('');
  const [confirmRejection, setConfirmRejection] = useState(false);
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [summaryItems, setSummaryItems] = useState<ErrorSummaryItem[]>([]);
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [reviewedNewBalance, setReviewedNewBalance] = useState(false);
  const [baseVersion, setBaseVersion] = useState(order.version);

  useEffect(() => {
    if (open && receipt) {
      setEvidenceRef('');
      setAcceptedRaw('');
      setRejectionCode('');
      setConfirmRejection(false);
      setNote('');
      setSubmitting(false);
      setFieldErrors({});
      setSummaryItems([]);
      setApiError(null);
      setPendingAttempt(null);
      setStaleConflict(false);
      setReviewedNewBalance(false);
      setBaseVersion(order.version);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, receipt?.id]);

  const preview = useMemo(() => {
    if (!receipt) return null;
    return computeInspectionPreview(receipt.net_kg, acceptedRaw);
  }, [receipt, acceptedRaw]);

  const hasRejection = Boolean(preview && !preview.exceedsNet && preview.rejectedMkg > 0n);

  // Clear rejection fields automatically if operator switches back to full accept
  useEffect(() => {
    if (!hasRejection) {
      if (rejectionCode) setRejectionCode('');
      if (confirmRejection) setConfirmRejection(false);
    }
  }, [hasRejection, rejectionCode, confirmRejection]);

  if (!receipt) return null;

  const validate = (): CreateInspectionPayload | null => {
    const errs: Record<string, string> = {};
    const items: ErrorSummaryItem[] = [];

    const normRef = normalizeReference(evidenceRef);
    if (!isValidReference(normRef)) {
      errs.evidence_ref = 'Use 1–48 characters: A–Z, 0–9, /, ., _, or -.';
    }

    const acceptedMkg = parseKg(acceptedRaw);
    const netMkg = parseKg(receipt.net_kg);
    if (acceptedMkg === null || acceptedMkg < 0n) {
      errs.accepted_kg = 'Enter a non-negative weight with up to 3 decimal places.';
    } else if (netMkg !== null && acceptedMkg > netMkg) {
      errs.accepted_kg = `Accepted weight cannot exceed net weight (${formatKgDisplay(netMkg, { unit: true })}).`;
    }

    const rejectedMkg =
      acceptedMkg !== null && netMkg !== null && acceptedMkg <= netMkg
        ? netMkg - acceptedMkg
        : 0n;

    if (rejectedMkg > 0n) {
      if (!rejectionCode) {
        errs.rejection_code = 'Select a rejection reason code.';
      }
      if (!note.trim()) {
        errs.note = 'Add a brief observation explaining the rejection.';
      }
      if (!confirmRejection) {
        errs.confirm_rejection = `Confirm the rejected remainder of ${formatKgDisplay(rejectedMkg, { unit: true })}.`;
      }
    }

    if (note.length > 500) {
      errs.note = 'Observation note must be 500 characters or fewer.';
    }

    const idMap: Record<string, string> = {
      evidence_ref: 'insp-evidence-ref',
      accepted_kg: 'insp-accepted',
      rejection_code: 'insp-rejection-code',
      note: 'insp-note',
      confirm_rejection: 'insp-confirm-rejection',
    };
    const labelMap: Record<string, string> = {
      evidence_ref: 'Evidence ref',
      accepted_kg: 'Accepted kg',
      rejection_code: 'Rejection code',
      note: 'Observation note',
      confirm_rejection: 'Rejected remainder confirmation',
    };

    for (const [k, msg] of Object.entries(errs)) {
      items.push({ fieldId: idMap[k], label: labelMap[k] ?? k, message: msg });
    }

    setFieldErrors(errs);
    setSummaryItems(items);

    if (items.length > 0 || acceptedMkg === null) {
      const firstId = items[0]?.fieldId;
      if (firstId) document.getElementById(firstId)?.focus();
      return null;
    }

    const payload: CreateInspectionPayload = {
      evidence_ref: normRef,
      accepted_kg: formatKgCanonical(acceptedMkg),
      note: note.trim(),
    };
    if (rejectedMkg > 0n && rejectionCode) {
      payload.rejection_code = rejectionCode;
    }
    return payload;
  };

  const executeAttempt = async (attempt: PendingAttempt) => {
    setSubmitting(true);
    setApiError(null);
    setFieldErrors({});
    setSummaryItems([]);
    try {
      const res = await api.createInspection(
        attempt.receiptId,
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
        } else {
          setPendingAttempt(null);
          const nextFieldErrs: Record<string, string> = {};
          const nextItems: ErrorSummaryItem[] = [];
          for (const [k, messages] of Object.entries(err.fieldErrors)) {
            if (messages[0]) {
              nextFieldErrs[k] = messages[0];
              nextItems.push({ label: k, message: messages[0] });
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
            message: 'Could not save QA inspection. Please try again.',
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
    if (staleConflict && !reviewedNewBalance) return;
    const payload = validate();
    if (!payload) return;

    await executeAttempt({
      receiptId: receipt.id,
      payload,
      idempotencyKey: generateIdempotencyKey(),
      ifMatchVersion: staleConflict ? order.version : baseVersion,
    });
  };

  const isLocked = Boolean(pendingAttempt);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Inspect load · ${receipt.ticket}`}
      subtitle={`${order.number} · ${order.material.grade} · Spec ${order.material.spec_ref} r${order.material.spec_revision}`}
      disableClose={submitting}
      maxWidthClass="max-w-xl"
    >
      {/* Evidence context strip */}
      <dl className="mb-4 grid grid-cols-2 gap-3 border-y border-af-line bg-af-paper px-3 py-2.5 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-af-muted">Challan / lot</dt>
          <dd className="mt-0.5 break-words font-mono text-sm font-semibold text-af-ink">
            {receipt.challan} · {receipt.lot}
          </dd>
        </div>
        <div>
          <dt className="text-af-muted">Measured net</dt>
          <dd className="mt-0.5 text-sm font-semibold text-af-ink tabular-nums">
            {formatKgDisplay(receipt.net_kg, { unit: true })}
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
            message="Retry the identical request below to safely reuse the same action key. If you reload, check existing inspections first."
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
            message={`Latest version is v${order.version}. Your inspection inputs are preserved below.`}
            requestId={apiError?.requestId}
          />
        )}

        {apiError && !apiError.isLostResponse && apiError.code !== 'STALE_VERSION' && (
          <ErrorSummary
            title="Could not record inspection"
            message={apiError.message}
            items={summaryItems}
            requestId={apiError.requestId}
          />
        )}

        {!apiError && summaryItems.length > 0 && <ErrorSummary items={summaryItems} />}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="insp-evidence-ref" className="af-label">
              Evidence reference <span className="text-af-error">*</span>
            </label>
            <input
              id="insp-evidence-ref"
              type="text"
              value={evidenceRef}
              disabled={submitting || isLocked}
              onChange={(e) => setEvidenceRef(e.target.value)}
              placeholder="QC-71"
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.evidence_ref)}
              className="af-input font-mono"
            />
            {fieldErrors.evidence_ref && (
              <p className="mt-1 text-xs text-af-error">{fieldErrors.evidence_ref}</p>
            )}
          </div>

          <div>
            <label htmlFor="insp-accepted" className="af-label">
              Accepted quantity (kg) <span className="text-af-error">*</span>
            </label>
            <div className="flex items-stretch">
              <input
                id="insp-accepted"
                type="text"
                inputMode="decimal"
                value={acceptedRaw}
                disabled={submitting || isLocked}
                onChange={(e) => setAcceptedRaw(e.target.value)}
                placeholder={receipt.net_kg}
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.accepted_kg)}
                className="af-input rounded-r-none border-r-0 text-right font-mono tabular-nums"
              />
              <span
                aria-hidden="true"
                className="inline-flex items-center rounded-r-control border border-af-control bg-af-paper px-2.5 text-xs font-medium text-af-muted"
              >
                kg
              </span>
            </div>
            {fieldErrors.accepted_kg && (
              <p className="mt-1 text-xs text-af-error">{fieldErrors.accepted_kg}</p>
            )}
          </div>
        </div>

        {/* Computed rejected remainder preview */}
        <div
          className={`text-xs ${
            preview?.exceedsNet
              ? 'af-note-error border border-af-error-border'
              : hasRejection
                ? 'af-note-copper border border-af-copper-border'
                : preview
                  ? 'af-note-primary border border-af-primary-border'
                  : 'border-y border-af-line bg-af-paper px-3 py-2.5 text-af-muted'
          }`}
        >
          {preview ? (
            preview.exceedsNet ? (
              <div className="flex items-center gap-2 font-semibold text-af-error">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                Accepted mass exceeds measured net (
                <span className="tabular-nums">
                  {formatKgDisplay(receipt.net_kg, { unit: true })}
                </span>
                ).
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-af-ink">
                  {hasRejection ? (
                    <AlertTriangle
                      className="h-4 w-4 shrink-0 text-af-copper-ink"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-af-primary-ink"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    Derived result: {preview.result}
                    {hasRejection ? ' — opens a quality rejection case' : ''}
                  </span>
                </div>
                <div className="font-mono text-sm font-semibold text-af-ink tabular-nums">
                  Rejected: {formatKgDisplay(preview.rejectedMkg, { unit: true })}
                </div>
              </div>
            )
          ) : (
            <span className="tabular-nums">
              Enter accepted mass to compute rejected remainder automatically (Accepted + Rejected ={' '}
              {formatKgDisplay(receipt.net_kg, { unit: true })}).
            </span>
          )}
        </div>

        {hasRejection && preview && (
          <div className="space-y-3 border-y border-af-copper-border bg-af-copper-soft/60 px-3.5 py-3">
            <div>
              <label htmlFor="insp-rejection-code" className="af-label">
                Rejection code <span className="text-af-error">*</span>
              </label>
              <select
                id="insp-rejection-code"
                value={rejectionCode}
                disabled={submitting || isLocked}
                onChange={(e) => setRejectionCode(e.target.value as RejectionCode | '')}
                aria-invalid={Boolean(fieldErrors.rejection_code)}
                className="af-input"
              >
                <option value="">Select reason…</option>
                {REJECTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {fieldErrors.rejection_code && (
                <p className="mt-1 text-xs text-af-error">{fieldErrors.rejection_code}</p>
              )}
            </div>

            <label
              htmlFor="insp-confirm-rejection"
              className="flex cursor-pointer items-start gap-2.5 text-xs text-af-ink"
            >
              <input
                id="insp-confirm-rejection"
                type="checkbox"
                checked={confirmRejection}
                disabled={submitting || isLocked}
                onChange={(e) => setConfirmRejection(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-af-control accent-af-primary"
              />
              <span>
                I confirm{' '}
                <strong className="font-semibold tabular-nums">
                  {formatKgDisplay(preview.rejectedMkg, { unit: true })}
                </strong>{' '}
                is rejected and understand rejection records a QA decision, not a physical return.
              </span>
            </label>
            {fieldErrors.confirm_rejection && (
              <p className="text-xs text-af-error">{fieldErrors.confirm_rejection}</p>
            )}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="insp-note" className="af-label">
              Observation note {hasRejection ? <span className="text-af-error">*</span> : '(optional)'}
            </label>
            <span className="text-xs text-af-faint tabular-nums">{note.length}/500</span>
          </div>
          <textarea
            id="insp-note"
            rows={3}
            maxLength={500}
            value={note}
            disabled={submitting || isLocked}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              hasRejection
                ? 'Describe the non-conformance observed during inspection…'
                : 'Optional note on grade/spec conformance…'
            }
            aria-invalid={Boolean(fieldErrors.note)}
            className="af-input"
          />
          {fieldErrors.note && (
            <p className="mt-1 text-xs text-af-error">{fieldErrors.note}</p>
          )}
        </div>

        {staleConflict && (
          <label className="af-note-copper flex cursor-pointer items-start gap-2.5 border border-af-copper-border text-xs">
            <input
              type="checkbox"
              checked={reviewedNewBalance}
              onChange={(e) => setReviewedNewBalance(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-af-control accent-af-primary"
            />
            <span className="text-af-ink">
              I reviewed the updated order (<span className="font-mono">v{order.version}</span>) and confirm recording this inspection.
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
            Leave pending
          </button>
          <button
            type="submit"
            disabled={submitting || (staleConflict && !reviewedNewBalance)}
            className="af-btn-primary"
          >
            {submitting
              ? 'Recording…'
              : pendingAttempt
                ? 'Retry identical request'
                : 'Record inspection'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
