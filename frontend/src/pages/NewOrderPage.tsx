import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Info, Lock, RefreshCw } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { ErrorSummary, type ErrorSummaryItem } from '../components/ErrorSummary';
import { api, ApiError } from '../lib/api';
import {
  formatKgCanonical,
  formatPctCanonical,
  parseKg,
  parsePct,
} from '../lib/decimal';
import {
  generateIdempotencyKey,
  isValidReference,
  normalizeReference,
  ROLE_LABELS,
} from '../lib/format';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';
import type { CreateOrderPayload } from '../lib/types';

interface PendingAttempt {
  payload: CreateOrderPayload;
  idempotencyKey: string;
}

const FIELD_IDS = {
  number: 'po-number',
  supplier_id: 'po-supplier',
  material_id: 'po-material',
  ordered_kg: 'po-ordered-kg',
  due_date: 'po-due-date',
  tolerance_pct: 'po-tolerance-pct',
  confirm_frozen: 'po-confirm-frozen',
} as const;

const FIELD_LABELS: Record<string, string> = {
  number: 'PO number',
  supplier_id: 'Supplier',
  material_id: 'Material',
  ordered_kg: 'Ordered quantity (kg)',
  due_date: 'Due date',
  tolerance_pct: 'Variance tolerance (%)',
  confirm_frozen: 'Frozen terms confirmation',
};

export function NewOrderPage() {
  const { user } = useSession();
  const { navigate } = useRouter();
  const queryClient = useQueryClient();

  const backToQueueUrl = useMemo(() => {
    try {
      const saved = sessionStorage.getItem('af_last_queue_url');
      if (saved && (saved === '/app/orders' || saved.startsWith('/app/orders?'))) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return '/app/orders';
  }, []);

  const [number, setNumber] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [orderedRaw, setOrderedRaw] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [toleranceRaw, setToleranceRaw] = useState('0.50');
  const [confirmFrozen, setConfirmFrozen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [summaryItems, setSummaryItems] = useState<ErrorSummaryItem[]>([]);
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null);

  // Minimal inline catalog provisioning state for brand-new workspaces
  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [matCode, setMatCode] = useState('');
  const [matName, setMatName] = useState('');
  const [matGrade, setMatGrade] = useState('');
  const [matSpecRef, setMatSpecRef] = useState('');
  const [matSpecRev, setMatSpecRev] = useState('1');
  const [catalogActionMsg, setCatalogActionMsg] = useState<string | null>(null);
  const [catalogActionErr, setCatalogActionErr] = useState<string | null>(null);
  const [catalogBusy, setCatalogBusy] = useState(false);

  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: () => api.getCatalog(),
    staleTime: 5 * 60_000,
    enabled: user?.role === 'BUYER',
  });

  const selectedMaterial = useMemo(
    () => (catalogQuery.data?.materials ?? []).find((m) => m.id === materialId) ?? null,
    [catalogQuery.data?.materials, materialId]
  );

  if (user?.role !== 'BUYER') {
    return (
      <div className="af-panel mx-auto max-w-xl p-6 text-center sm:p-8">
        <Lock className="mx-auto h-8 w-8 text-af-faint" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-semibold text-af-ink">
          Buyer role required
        </h1>
        <p className="mt-1.5 text-sm text-af-muted">
          Only buyers can issue new purchase orders. Your current role is{' '}
          {user ? ROLE_LABELS[user.role] : 'unknown'}. Contact your plant buyer to
          add approved suppliers, materials, or purchase orders.
        </p>
        <div className="mt-5">
          <Link to={backToQueueUrl} className="af-btn-primary">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Return to work queue
          </Link>
        </div>
      </div>
    );
  }

  const validate = (): CreateOrderPayload | null => {
    const errs: Record<string, string> = {};
    const items: ErrorSummaryItem[] = [];

    const normNum = normalizeReference(number);
    if (!isValidReference(normNum)) {
      errs.number = 'Use 1–48 characters: A–Z, 0–9, /, ., _, or -.';
    }
    if (!supplierId) {
      errs.supplier_id = 'Select an active supplier from this plant.';
    }
    if (!materialId) {
      errs.material_id = 'Select an active material from this plant.';
    }
    const orderedMkg = parseKg(orderedRaw);
    if (orderedMkg === null || orderedMkg <= 0n) {
      errs.ordered_kg = 'Enter a positive quantity with up to 3 decimal places.';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      errs.due_date = 'Select a valid due date (YYYY-MM-DD).';
    }
    const tolBps = parsePct(toleranceRaw);
    if (tolBps === null || tolBps < 0n || tolBps > 10_000n) {
      errs.tolerance_pct = 'Enter a percentage from 0.00 to 100.00 (max 2 decimal places).';
    }
    if (!confirmFrozen) {
      errs.confirm_frozen =
        'Confirm that grade, spec revision, quantity, and tolerance are frozen once issued.';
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

    if (items.length > 0 || orderedMkg === null || tolBps === null) {
      const firstId = items[0]?.fieldId;
      if (firstId) document.getElementById(firstId)?.focus();
      return null;
    }

    return {
      number: normNum,
      supplier_id: supplierId,
      material_id: materialId,
      ordered_kg: formatKgCanonical(orderedMkg),
      due_date: dueDate,
      tolerance_pct: formatPctCanonical(tolBps),
    };
  };

  const executeAttempt = async (attempt: PendingAttempt) => {
    setSubmitting(true);
    setApiError(null);
    setFieldErrors({});
    setSummaryItems([]);

    try {
      const res = await api.createOrder(attempt.payload, attempt.idempotencyKey);
      setPendingAttempt(null);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      navigate(`/app/orders/${res.order_id}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setApiError(err);
        if (err.isLostResponse) {
          setPendingAttempt(attempt);
        } else {
          setPendingAttempt(null);
          const nextFieldErrs: Record<string, string> = {};
          const nextItems: ErrorSummaryItem[] = [];
          for (const [k, messages] of Object.entries(err.fieldErrors)) {
            if (messages[0]) {
              nextFieldErrs[k] = messages[0];
              nextItems.push({
                fieldId: FIELD_IDS[k as keyof typeof FIELD_IDS],
                label: FIELD_LABELS[k] ?? k,
                message: messages[0],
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
            message: 'Could not issue purchase order. Please try again.',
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
    const payload = validate();
    if (!payload) return;
    await executeAttempt({
      payload,
      idempotencyKey: generateIdempotencyKey(),
    });
  };

  const isLocked = Boolean(pendingAttempt);

  const handleAddSupplier = async () => {
    if (catalogBusy) return;
    setCatalogBusy(true);
    setCatalogActionErr(null);
    setCatalogActionMsg(null);
    try {
      const created = await api.createSupplier({
        code: supCode.trim(),
        name: supName.trim(),
      });
      setSupCode('');
      setSupName('');
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      setSupplierId(created.id);
      setCatalogActionMsg(`Added supplier ${created.name} (${created.code}).`);
    } catch (err) {
      setCatalogActionErr(
        err instanceof ApiError ? err.message : 'Could not add supplier.'
      );
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleAddMaterial = async () => {
    if (catalogBusy) return;
    const rev = Number.parseInt(matSpecRev, 10);
    if (!Number.isFinite(rev) || rev < 1) {
      setCatalogActionErr('Specification revision must be an integer >= 1.');
      return;
    }
    setCatalogBusy(true);
    setCatalogActionErr(null);
    setCatalogActionMsg(null);
    try {
      const created = await api.createMaterial({
        code: matCode.trim(),
        name: matName.trim(),
        grade: matGrade.trim(),
        spec_ref: matSpecRef.trim(),
        spec_revision: rev,
      });
      setMatCode('');
      setMatName('');
      setMatGrade('');
      setMatSpecRef('');
      setMatSpecRev('1');
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      setMaterialId(created.id);
      setCatalogActionMsg(`Added material ${created.name} (${created.grade}).`);
    } catch (err) {
      setCatalogActionErr(
        err instanceof ApiError ? err.message : 'Could not add material.'
      );
    } finally {
      setCatalogBusy(false);
    }
  };

  const needsSuppliers =
    catalogQuery.isSuccess && (catalogQuery.data?.suppliers.length ?? 0) === 0;
  const needsMaterials =
    catalogQuery.isSuccess && (catalogQuery.data?.materials.length ?? 0) === 0;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <Link
          to={backToQueueUrl}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-af-muted transition-colors hover:text-af-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to work queue
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-af-ink">
          Issue purchase order
        </h1>
        <p className="mt-1 text-sm text-af-muted">
          Plant:{' '}
          <strong className="font-medium text-af-ink">{user.plant.name}</strong>{' '}
          (<span className="font-mono">{user.plant.code}</span>). Commercial terms
          are frozen once issued.
        </p>
      </header>

      {(needsSuppliers || needsMaterials) && (
        <section
          aria-labelledby="catalog-setup-heading"
          className="space-y-4 rounded-control border border-af-line bg-af-paper p-4 sm:p-5"
        >
          <div>
            <h2
              id="catalog-setup-heading"
              className="text-sm font-semibold text-af-ink"
            >
              Complete plant catalog setup before issuing your first PO
            </h2>
            <p className="mt-1 text-sm text-af-muted">
              New workspaces start with zero suppliers and zero materials. Add an
              approved supplier and material specification below — your draft order
              entries are preserved.
            </p>
          </div>
          {catalogActionErr && (
            <p role="alert" className="af-note-error text-sm font-medium">
              {catalogActionErr}
            </p>
          )}
          {catalogActionMsg && (
            <p role="status" className="af-note-primary text-sm font-medium">
              {catalogActionMsg}
            </p>
          )}
          {needsSuppliers && (
            <div className="space-y-2 border-t border-af-line pt-3">
              <p className="text-xs font-medium text-af-muted">Add supplier</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  aria-label="Supplier code"
                  placeholder="Code (e.g. ORION)"
                  value={supCode}
                  onChange={(e) => setSupCode(e.target.value)}
                  className="af-input font-mono"
                />
                <input
                  type="text"
                  aria-label="Supplier name"
                  placeholder="Supplier name"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  className="af-input"
                />
                <button
                  type="button"
                  disabled={catalogBusy || !supCode.trim() || !supName.trim()}
                  onClick={() => void handleAddSupplier()}
                  className="af-btn-secondary"
                >
                  Add supplier
                </button>
              </div>
            </div>
          )}
          {needsMaterials && (
            <div className="space-y-2 border-t border-af-line pt-3">
              <p className="text-xs font-medium text-af-muted">
                Add material specification
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-6">
                <input
                  type="text"
                  aria-label="Material code"
                  placeholder="Code"
                  value={matCode}
                  onChange={(e) => setMatCode(e.target.value)}
                  className="af-input font-mono sm:col-span-1"
                />
                <input
                  type="text"
                  aria-label="Material name"
                  placeholder="Material name"
                  value={matName}
                  onChange={(e) => setMatName(e.target.value)}
                  className="af-input sm:col-span-2"
                />
                <input
                  type="text"
                  aria-label="Grade"
                  placeholder="Grade"
                  value={matGrade}
                  onChange={(e) => setMatGrade(e.target.value)}
                  className="af-input font-mono sm:col-span-1"
                />
                <input
                  type="text"
                  aria-label="Specification reference"
                  placeholder="Spec ref"
                  value={matSpecRef}
                  onChange={(e) => setMatSpecRef(e.target.value)}
                  className="af-input font-mono sm:col-span-1"
                />
                <input
                  type="number"
                  min={1}
                  aria-label="Specification revision"
                  placeholder="Rev"
                  value={matSpecRev}
                  onChange={(e) => setMatSpecRev(e.target.value)}
                  className="af-input tabular-nums sm:col-span-1"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={
                    catalogBusy ||
                    !matCode.trim() ||
                    !matName.trim() ||
                    !matGrade.trim() ||
                    !matSpecRef.trim()
                  }
                  onClick={() => void handleAddMaterial()}
                  className="af-btn-secondary"
                >
                  Add material
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {catalogQuery.isError && (
        <ErrorSummary
          title="Could not load plant catalog"
          message={
            catalogQuery.error instanceof ApiError
              ? catalogQuery.error.message
              : 'Suppliers and materials could not be loaded.'
          }
          actions={
            <button
              type="button"
              onClick={() => void catalogQuery.refetch()}
              className="af-btn-danger"
            >
              Retry
            </button>
          }
        />
      )}

      <form onSubmit={handleSubmit} noValidate className="af-panel divide-y divide-af-line">
        {(apiError || summaryItems.length > 0) && (
          <div className="space-y-3 p-5 sm:p-6">
            {apiError?.isLostResponse && pendingAttempt && (
              <ErrorSummary
                tone="warning"
                title="We could not confirm whether this saved."
                message="Retry the identical request below to safely reuse the same action key without creating a duplicate order. If you reload, check the queue first."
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

            {apiError && !apiError.isLostResponse && (
              <ErrorSummary
                title="Could not issue purchase order"
                message={apiError.message}
                items={summaryItems}
                requestId={apiError.requestId}
              />
            )}

            {!apiError && summaryItems.length > 0 && (
              <ErrorSummary items={summaryItems} />
            )}
          </div>
        )}

        {/* Section 1: PO reference */}
        <fieldset className="space-y-4 p-5 sm:p-6">
          <legend className="sr-only">PO reference</legend>
          <h2 aria-hidden="true" className="text-sm font-semibold text-af-ink">
            PO reference
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={FIELD_IDS.number} className="af-label">
                PO number <span className="text-af-error">*</span>
              </label>
              <input
                id={FIELD_IDS.number}
                type="text"
                value={number}
                disabled={submitting || isLocked}
                onChange={(e) => setNumber(e.target.value)}
                placeholder="AF-2048"
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.number)}
                className="af-input font-mono"
              />
              {fieldErrors.number && (
                <p className="mt-1.5 text-xs text-af-error">{fieldErrors.number}</p>
              )}
            </div>

            <div>
              <label htmlFor={FIELD_IDS.due_date} className="af-label">
                Due date <span className="text-af-error">*</span>
              </label>
              <input
                id={FIELD_IDS.due_date}
                type="date"
                value={dueDate}
                disabled={submitting || isLocked}
                onChange={(e) => setDueDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.due_date)}
                className="af-input tabular-nums"
              />
              {fieldErrors.due_date && (
                <p className="mt-1.5 text-xs text-af-error">
                  {fieldErrors.due_date}
                </p>
              )}
            </div>
          </div>
        </fieldset>

        {/* Section 2: Supplier & material specification */}
        <fieldset className="space-y-4 p-5 sm:p-6">
          <legend className="sr-only">Supplier &amp; material specification</legend>
          <h2 aria-hidden="true" className="text-sm font-semibold text-af-ink">
            Supplier &amp; material specification
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={FIELD_IDS.supplier_id} className="af-label">
                Supplier <span className="text-af-error">*</span>
              </label>
              <select
                id={FIELD_IDS.supplier_id}
                value={supplierId}
                disabled={submitting || isLocked || catalogQuery.isLoading}
                onChange={(e) => setSupplierId(e.target.value)}
                aria-invalid={Boolean(fieldErrors.supplier_id)}
                className="af-input"
              >
                <option value="">
                  {catalogQuery.isLoading
                    ? 'Loading suppliers…'
                    : 'Select supplier…'}
                </option>
                {(catalogQuery.data?.suppliers ?? []).map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name} ({sup.code})
                  </option>
                ))}
              </select>
              {fieldErrors.supplier_id && (
                <p className="mt-1.5 text-xs text-af-error">
                  {fieldErrors.supplier_id}
                </p>
              )}
            </div>

            <div>
              <label htmlFor={FIELD_IDS.material_id} className="af-label">
                Material <span className="text-af-error">*</span>
              </label>
              <select
                id={FIELD_IDS.material_id}
                value={materialId}
                disabled={submitting || isLocked || catalogQuery.isLoading}
                onChange={(e) => setMaterialId(e.target.value)}
                aria-invalid={Boolean(fieldErrors.material_id)}
                className="af-input"
              >
                <option value="">
                  {catalogQuery.isLoading
                    ? 'Loading materials…'
                    : 'Select material…'}
                </option>
                {(catalogQuery.data?.materials ?? []).map((mat) => (
                  <option key={mat.id} value={mat.id}>
                    {mat.name} ({mat.grade})
                  </option>
                ))}
              </select>
              {fieldErrors.material_id && (
                <p className="mt-1.5 text-xs text-af-error">
                  {fieldErrors.material_id}
                </p>
              )}
            </div>
          </div>

          {selectedMaterial && (
            <div className="af-note-primary flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="break-words text-af-ink">
                  Freezes grade{' '}
                  <strong className="font-semibold">
                    {selectedMaterial.grade}
                  </strong>{' '}
                  and specification{' '}
                  <strong className="font-mono font-semibold">
                    {selectedMaterial.spec_ref} r{selectedMaterial.spec_revision}
                  </strong>
                </span>
              </div>
              <span className="font-mono text-af-muted">
                {selectedMaterial.code}
              </span>
            </div>
          )}
        </fieldset>

        {/* Section 3: Order quantities */}
        <fieldset className="space-y-4 p-5 sm:p-6">
          <legend className="sr-only">Order quantities</legend>
          <h2 aria-hidden="true" className="text-sm font-semibold text-af-ink">
            Order quantities
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={FIELD_IDS.ordered_kg} className="af-label">
                Ordered quantity <span className="text-af-error">*</span>
              </label>
              <div className="flex items-stretch">
                <input
                  id={FIELD_IDS.ordered_kg}
                  type="text"
                  inputMode="decimal"
                  value={orderedRaw}
                  disabled={submitting || isLocked}
                  onChange={(e) => setOrderedRaw(e.target.value)}
                  placeholder="10000.000"
                  autoComplete="off"
                  aria-invalid={Boolean(fieldErrors.ordered_kg)}
                  className="af-input rounded-r-none border-r-0 text-right font-mono tabular-nums"
                />
                <span className="inline-flex items-center rounded-r-control border border-af-control bg-af-paper px-3 text-sm font-medium text-af-muted">
                  kg
                </span>
              </div>
              <p className="mt-1.5 text-xs text-af-faint">
                Exact decimal kilograms, up to 3 decimal places.
              </p>
              {fieldErrors.ordered_kg && (
                <p className="mt-1 text-xs text-af-error">
                  {fieldErrors.ordered_kg}
                </p>
              )}
            </div>

            <div>
              <label htmlFor={FIELD_IDS.tolerance_pct} className="af-label">
                Variance tolerance <span className="text-af-error">*</span>
              </label>
              <div className="flex items-stretch">
                <input
                  id={FIELD_IDS.tolerance_pct}
                  type="text"
                  inputMode="decimal"
                  value={toleranceRaw}
                  disabled={submitting || isLocked}
                  onChange={(e) => setToleranceRaw(e.target.value)}
                  placeholder="0.50"
                  autoComplete="off"
                  aria-invalid={Boolean(fieldErrors.tolerance_pct)}
                  className="af-input rounded-r-none border-r-0 text-right font-mono tabular-nums"
                />
                <span className="inline-flex items-center rounded-r-control border border-af-control bg-af-paper px-3 text-sm font-medium text-af-muted">
                  %
                </span>
              </div>
              <p className="mt-1.5 text-xs text-af-faint">
                0.50 means half a percent (0.00–100.00).
              </p>
              {fieldErrors.tolerance_pct && (
                <p className="mt-1 text-xs text-af-error">
                  {fieldErrors.tolerance_pct}
                </p>
              )}
            </div>
          </div>

          <label
            htmlFor={FIELD_IDS.confirm_frozen}
            className={`flex cursor-pointer items-start gap-3 rounded-control border p-3.5 text-sm ${
              fieldErrors.confirm_frozen
                ? 'border-af-error-border bg-af-error-soft text-af-ink'
                : 'border-af-line bg-af-paper text-af-ink'
            }`}
          >
            <input
              id={FIELD_IDS.confirm_frozen}
              type="checkbox"
              checked={confirmFrozen}
              disabled={submitting || isLocked}
              onChange={(e) => setConfirmFrozen(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 rounded border-af-control accent-af-primary"
            />
            <span className="leading-relaxed">
              I’ve checked the order details. They can’t be edited after issue.
            </span>
          </label>
          {fieldErrors.confirm_frozen && (
            <p className="text-xs text-af-error">{fieldErrors.confirm_frozen}</p>
          )}
        </fieldset>

        {/* Actions */}
        <div className="flex flex-col-reverse gap-2 bg-af-paper px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <Link to={backToQueueUrl} className="af-btn-secondary">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting || catalogQuery.isLoading}
            className="af-btn-primary"
          >
            {submitting
              ? 'Issuing PO…'
              : pendingAttempt
                ? 'Retry identical request'
                : 'Issue purchase order'}
          </button>
        </div>
      </form>
    </div>
  );
}
