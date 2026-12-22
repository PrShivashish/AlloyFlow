import { Info, RefreshCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import { formatKgDisplay } from '../../lib/decimal';
import {
  generateIdempotencyKey,
  isValidReference,
  normalizeReference,
  RESOLUTION_OPTIONS,
} from '../../lib/format';
import type {
  CaseItem,
  OrderDetail,
  ResolutionOutcome,
  ResolveCasePayload,
  ResolveCaseResponse,
} from '../../lib/types';
import { CaseKindBadge } from '../Badge';
import { ErrorSummary, type ErrorSummaryItem } from '../ErrorSummary';
import { Modal } from '../Modal';

interface CaseResolveModalProps {
  open: boolean;
  onClose: () => void;
  order: OrderDetail;
  caseItem: CaseItem | null;
  onSuccess: (res: ResolveCaseResponse) => void;
  onRefreshOrder: () => Promise<void>;
}

interface PendingAttempt {
  caseId: string;
  payload: ResolveCasePayload;
  idempotencyKey: string;
  ifMatchVersion: number;
}

export function CaseResolveModal({
  open,
  onClose,
  order,
  caseItem,
  onSuccess,
  onRefreshOrder,
}: CaseResolveModalProps) {
  const [outcome, setOutcome] = useState<ResolutionOutcome | ''>('');
  const [evidenceRef, setEvidenceRef] = useState('');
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
    if (open && caseItem) {
      setOutcome('');
      setEvidenceRef('');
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
  }, [open, caseItem?.id]);

  if (!caseItem) return null;

  const validate = (): ResolveCasePayload | null => {
    const errs: Record<string, string> = {};
    const items: ErrorSummaryItem[] = [];
    const normRef = normalizeReference(evidenceRef);

    if (!outcome) {
      errs.outcome = 'Select a resolution outcome.';
    }
    if (!isValidReference(normRef)) {
      errs.evidence_ref = 'Use 1–48 characters: A–Z, 0–9, /, ., _, or -.';
    }
    if (!note.trim()) {
      errs.note = 'Add a documented explanation supporting this resolution.';
    } else if (note.length > 500) {
      errs.note = 'Resolution note must be 500 characters or fewer.';
    }

    const idMap: Record<string, string> = {
      outcome: 'resolve-outcome',
      evidence_ref: 'resolve-evidence',
      note: 'resolve-note',
    };
    const labelMap: Record<string, string> = {
      outcome: 'Outcome',
      evidence_ref: 'Evidence ref',
      note: 'Resolution note',
    };

    for (const [k, msg] of Object.entries(errs)) {
      items.push({ fieldId: idMap[k], label: labelMap[k] ?? k, message: msg });
    }

    setFieldErrors(errs);
    setSummaryItems(items);
    if (items.length > 0 || !outcome) {
      const firstId = items[0]?.fieldId;
      if (firstId) document.getElementById(firstId)?.focus();
      return null;
    }

    return {
      outcome,
      evidence_ref: normRef,
      note: note.trim(),
    };
  };

  const executeAttempt = async (attempt: PendingAttempt) => {
    setSubmitting(true);
    setApiError(null);
    setFieldErrors({});
    setSummaryItems([]);
    try {
      const res = await api.resolveCase(
        attempt.caseId,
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
            message: 'Could not resolve discrepancy case. Please try again.',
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
      caseId: caseItem.id,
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
      title="Resolve discrepancy case"
      subtitle={`${order.number} · Originating receipt ${caseItem.ticket}`}
      disableClose={submitting}
      maxWidthClass="max-w-lg"
    >
      {/* Flat context strip */}
      <div className="mb-4 border-y border-af-line bg-af-paper px-3 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <CaseKindBadge kind={caseItem.kind} />
          <span className="break-words font-mono font-medium text-af-muted">
            {caseItem.ticket} · {caseItem.challan} · Lot {caseItem.lot}
          </span>
        </div>
        <div className="mt-1.5 break-words text-sm font-semibold text-af-ink">
          {caseItem.label}
        </div>
        <div className="mt-1 text-af-muted tabular-nums">
          Affected:{' '}
          <strong className="font-semibold text-af-ink">
            {formatKgDisplay(caseItem.affected_kg, {
              unit: true,
              signed: caseItem.kind === 'WEIGHT',
            })}
          </strong>{' '}
          · Source ref:{' '}
          <span className="break-all font-mono text-af-ink">
            {caseItem.evidence_ref_source}
          </span>
        </div>
      </div>

      {/* Verbatim domain notice */}
      <div className="mb-4 flex items-start gap-2.5 rounded-r-control border border-af-info-border border-l-[3px] border-l-af-info-ink bg-af-info-soft px-3.5 py-2.5 text-xs text-af-info-ink">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="font-semibold">Order quantities will stay unchanged.</p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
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
            message={`Latest version is v${order.version}. Your entries have been preserved below.`}
            requestId={apiError?.requestId}
          />
        )}

        {apiError && !apiError.isLostResponse && apiError.code !== 'STALE_VERSION' && (
          <ErrorSummary
            title="Could not resolve case"
            message={apiError.message}
            items={summaryItems}
            requestId={apiError.requestId}
          />
        )}

        {!apiError && summaryItems.length > 0 && <ErrorSummary items={summaryItems} />}

        <div>
          <label htmlFor="resolve-outcome" className="af-label">
            Resolution outcome <span className="text-af-error">*</span>
          </label>
          <select
            id="resolve-outcome"
            value={outcome}
            disabled={submitting || isLocked}
            onChange={(e) => setOutcome(e.target.value as ResolutionOutcome | '')}
            aria-invalid={Boolean(fieldErrors.outcome)}
            className="af-input"
          >
            <option value="">Select outcome…</option>
            {RESOLUTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {outcome && (
            <p className="mt-1.5 text-xs text-af-muted">
              {RESOLUTION_OPTIONS.find((o) => o.value === outcome)?.description}
            </p>
          )}
          {fieldErrors.outcome && (
            <p className="mt-1 text-xs text-af-error">{fieldErrors.outcome}</p>
          )}
        </div>

        <div>
          <label htmlFor="resolve-evidence" className="af-label">
            Evidence reference <span className="text-af-error">*</span>
          </label>
          <input
            id="resolve-evidence"
            type="text"
            value={evidenceRef}
            disabled={submitting || isLocked}
            onChange={(e) => setEvidenceRef(e.target.value)}
            placeholder="SUP-NOTE-71"
            autoComplete="off"
            aria-invalid={Boolean(fieldErrors.evidence_ref)}
            className="af-input font-mono"
          />
          {fieldErrors.evidence_ref && (
            <p className="mt-1 text-xs text-af-error">{fieldErrors.evidence_ref}</p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="resolve-note" className="af-label">
              Resolution note <span className="text-af-error">*</span>
            </label>
            <span className="text-xs text-af-faint tabular-nums">{note.length}/500</span>
          </div>
          <textarea
            id="resolve-note"
            rows={3}
            maxLength={500}
            value={note}
            disabled={submitting || isLocked}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Document how the discrepancy was verified or covered…"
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
              I reviewed the updated order (<span className="font-mono">v{order.version}</span>) and confirm resolving this case.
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
              ? 'Resolving…'
              : pendingAttempt
                ? 'Retry identical request'
                : 'Resolve case'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
