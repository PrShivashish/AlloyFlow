import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { formatKgDisplay, parseKg, ratioPercent } from '../../lib/decimal';
import type { OrderDetail } from '../../lib/types';

interface ReconciliationLedgerProps {
  order: OrderDetail;
}

export function ReconciliationLedger({ order }: ReconciliationLedgerProps) {
  const orderedMkg = parseKg(order.ordered_kg) ?? 0n;
  const receivedMkg = parseKg(order.received_kg) ?? 0n;
  const acceptedMkg = parseKg(order.accepted_kg) ?? 0n;
  const pendingMkg = parseKg(order.pending_kg) ?? 0n;
  const rejectedMkg = parseKg(order.rejected_kg) ?? 0n;
  const outstandingMkg = parseKg(order.outstanding_kg) ?? 0n;
  const receivableMkg = parseKg(order.receivable_kg) ?? 0n;

  // Scale ratios via BigInt helper solely for CSS compositor transform: scaleX(...)
  const acceptedScale = ratioPercent(acceptedMkg, orderedMkg) / 100;
  const pendingOverlayRatio =
    orderedMkg > 0n
      ? ratioPercent(acceptedMkg + pendingMkg, orderedMkg) / 100
      : 0;
  const acceptedPctLabel = ratioPercent(acceptedMkg, orderedMkg);
  const receivedOverOrdered = receivedMkg > orderedMkg;
  const showReplacementNote = receivedOverOrdered || rejectedMkg > 0n;

  return (
    <section aria-labelledby="ledger-heading" className="af-panel overflow-hidden">
      {/* Ledger header + fulfillment bar */}
      <div className="border-b border-af-line px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="ledger-heading"
            className="text-lg font-semibold tracking-tight text-af-ink sm:text-xl"
          >
            Reconciliation ledger
          </h2>
          <p className="text-sm text-af-muted tabular-nums">
            <span className="font-semibold text-af-ink">
              {formatKgDisplay(acceptedMkg)} / {formatKgDisplay(orderedMkg)} kg
            </span>{' '}
            accepted{' '}
            <span className="text-af-faint">({acceptedPctLabel.toFixed(1)}%)</span>
          </p>
        </div>

        {/* Crisp hatched weighbridge progress track using transform: scaleX only */}
        <div className="mt-3">
          <div
            className="af-ledger-track relative"
            role="img"
            aria-label={`Fulfillment progress: ${formatKgDisplay(acceptedMkg, { unit: true })} accepted and ${formatKgDisplay(pendingMkg, { unit: true })} awaiting QA out of ${formatKgDisplay(orderedMkg, { unit: true })} ordered.`}
          >
            {pendingMkg > 0n && pendingOverlayRatio > 0 && (
              <div
                className="af-ledger-fill-pending absolute inset-0"
                style={{ transform: `scaleX(${pendingOverlayRatio})` }}
              />
            )}
            {acceptedScale > 0 && (
              <div
                className="af-ledger-fill relative"
                style={{ transform: `scaleX(${acceptedScale})` }}
              />
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-af-muted">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-[2px] bg-af-primary"
                aria-hidden="true"
              />
              Accepted
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-[2px] bg-af-copper-accent"
                aria-hidden="true"
              />
              Awaiting QA
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-[2px] border border-af-line bg-af-subtle"
                aria-hidden="true"
              />
              Remaining
            </span>
          </div>
        </div>
      </div>

      {/* Explicit 6-metric numeric grid (flat hairline rules, zero nested cards) */}
      <dl className="grid grid-cols-2 gap-px bg-af-line sm:grid-cols-3 lg:grid-cols-6">
        <div className="flex min-w-0 flex-col bg-af-card px-3.5 py-3.5 sm:px-5">
          <dt className="min-h-[2rem] text-xs font-medium leading-4 text-af-muted">
            Ordered
          </dt>
          <dd className="mt-1 break-words text-base font-semibold tracking-tight text-af-ink tabular-nums sm:text-lg">
            {formatKgDisplay(order.ordered_kg, { unit: true })}
          </dd>
          <dd className="mt-0.5 text-xs text-af-faint">Contracted</dd>
        </div>

        <div className="flex min-w-0 flex-col bg-af-card px-3.5 py-3.5 sm:px-5">
          <dt className="min-h-[2rem] text-xs font-medium leading-4 text-af-muted">
            Received
          </dt>
          <dd className="mt-1 break-words text-base font-semibold tracking-tight text-af-ink tabular-nums sm:text-lg">
            {formatKgDisplay(order.received_kg, { unit: true })}
          </dd>
          <dd className="mt-0.5 text-xs text-af-faint">Weighbridge net</dd>
        </div>

        <div className="flex min-w-0 flex-col bg-af-primary-soft px-3.5 py-3.5 sm:px-5">
          <dt className="min-h-[2rem] text-xs font-medium leading-4 text-af-primary-ink">
            Accepted
          </dt>
          <dd className="mt-1 break-words text-base font-semibold tracking-tight text-af-primary-ink tabular-nums sm:text-lg">
            {formatKgDisplay(order.accepted_kg, { unit: true })}
          </dd>
          <dd className="mt-0.5 text-xs text-af-muted">Cleared by QA</dd>
        </div>

        <div
          className={`flex min-w-0 flex-col px-3.5 py-3.5 sm:px-5 ${
            pendingMkg > 0n ? 'bg-af-copper-soft' : 'bg-af-card'
          }`}
        >
          <dt
            className={`min-h-[2rem] text-xs font-medium leading-4 ${
              pendingMkg > 0n ? 'text-af-copper-ink' : 'text-af-muted'
            }`}
          >
            Awaiting QA
          </dt>
          <dd
            className={`mt-1 break-words text-base font-semibold tracking-tight tabular-nums sm:text-lg ${
              pendingMkg > 0n ? 'text-af-copper-ink' : 'text-af-ink'
            }`}
          >
            {formatKgDisplay(order.pending_kg, { unit: true })}
          </dd>
          <dd className="mt-0.5 text-xs text-af-faint">Held pending</dd>
        </div>

        <div
          className={`flex min-w-0 flex-col px-3.5 py-3.5 sm:px-5 ${
            rejectedMkg > 0n ? 'bg-af-error-soft' : 'bg-af-card'
          }`}
        >
          <dt
            className={`min-h-[2rem] text-xs font-medium leading-4 ${
              rejectedMkg > 0n ? 'text-af-error' : 'text-af-muted'
            }`}
          >
            Rejected (not counted toward PO)
          </dt>
          <dd
            className={`mt-1 break-words text-base font-semibold tracking-tight tabular-nums sm:text-lg ${
              rejectedMkg > 0n ? 'text-af-error' : 'text-af-ink'
            }`}
          >
            {formatKgDisplay(order.rejected_kg, { unit: true })}
          </dd>
          <dd className="mt-0.5 text-xs text-af-faint">Excluded from balance</dd>
        </div>

        <div className="flex min-w-0 flex-col bg-af-paper px-3.5 py-3.5 sm:px-5">
          <dt className="min-h-[2rem] text-xs font-medium leading-4 text-af-muted">
            Outstanding
          </dt>
          <dd className="mt-1 break-words text-base font-semibold tracking-tight text-af-ink tabular-nums sm:text-lg">
            {formatKgDisplay(outstandingMkg, { unit: true })}
          </dd>
          <dd className="mt-0.5 text-xs text-af-primary-ink tabular-nums">
            Available to receive:{' '}
            <strong className="font-semibold">
              {formatKgDisplay(receivableMkg, { unit: true })}
            </strong>
          </dd>
        </div>
      </dl>

      {/* Plain-language operational notices */}
      {(pendingMkg > 0n ||
        showReplacementNote ||
        (order.status === 'OPEN' &&
          pendingMkg === 0n &&
          outstandingMkg === 0n &&
          order.open_case_count === 0)) && (
        <div className="space-y-2 border-t border-af-line bg-af-card px-4 py-3.5 sm:px-6">
          {pendingMkg > 0n && (
            <div role="status" className="af-note-copper flex items-start gap-2.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="tabular-nums">
                {formatKgDisplay(pendingMkg, { unit: true })} is waiting for QA
                inspection. You can still receive up to{' '}
                <strong className="font-semibold">
                  {formatKgDisplay(receivableMkg, { unit: true })}
                </strong>{' '}
                now.
              </p>
            </div>
          )}

          {showReplacementNote && (
            <div className="flex items-start gap-2.5 rounded-control bg-af-paper px-3.5 py-2.5 text-sm text-af-muted">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-af-faint" aria-hidden="true" />
              <p className="tabular-nums">
                {receivedOverOrdered ? (
                  <>
                    Total received ({formatKgDisplay(receivedMkg, { unit: true })})
                    exceeds the ordered{' '}
                    {formatKgDisplay(orderedMkg, { unit: true })} because{' '}
                    <strong className="font-semibold text-af-ink">
                      {formatKgDisplay(rejectedMkg, { unit: true })} rejected
                    </strong>{' '}
                    was replaced without counting toward PO capacity.
                  </>
                ) : (
                  <>
                    <strong className="font-semibold text-af-ink">
                      {formatKgDisplay(rejectedMkg, { unit: true })} rejected
                    </strong>{' '}
                    stays in received history and never counts toward fulfillment
                    or reduces available capacity.
                  </>
                )}
              </p>
            </div>
          )}

          {order.status === 'OPEN' &&
            pendingMkg === 0n &&
            outstandingMkg === 0n &&
            order.open_case_count === 0 && (
              <div role="status" className="af-note-primary flex items-start gap-2.5 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                  Full contracted quantity accepted, zero weight awaiting QA, and no
                  open cases. Ready for buyer closure.
                </p>
              </div>
            )}
        </div>
      )}

      {/* Expandable audit reconciliation equation */}
      <details className="border-t border-af-line bg-af-paper">
        <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-medium text-af-muted transition-colors hover:text-af-ink sm:px-6">
          Show calculation explanation &amp; symbols
        </summary>
        <div className="space-y-3 border-t border-af-rule-subtle px-4 py-3 text-xs text-af-muted sm:px-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <div className="font-medium text-af-ink">Mass conservation</div>
              <div className="mt-1 font-mono tabular-nums">
                R = A + H + J
              </div>
              <div className="mt-0.5 font-mono text-af-ink tabular-nums">
                {formatKgDisplay(receivedMkg)} = {formatKgDisplay(acceptedMkg)} +{' '}
                {formatKgDisplay(pendingMkg)} + {formatKgDisplay(rejectedMkg)} kg
              </div>
            </div>
            <div>
              <div className="font-medium text-af-ink">Outstanding balance</div>
              <div className="mt-1 font-mono tabular-nums">
                Q − A = {formatKgDisplay(orderedMkg)} − {formatKgDisplay(acceptedMkg)}
              </div>
              <div className="mt-0.5 font-mono text-af-ink tabular-nums">
                = {formatKgDisplay(outstandingMkg, { unit: true })}
              </div>
            </div>
            <div>
              <div className="font-medium text-af-ink">Available to receive</div>
              <div className="mt-1 font-mono tabular-nums">
                Q − A − H = {formatKgDisplay(orderedMkg)} −{' '}
                {formatKgDisplay(acceptedMkg)} − {formatKgDisplay(pendingMkg)}
              </div>
              <div className="mt-0.5 font-mono text-af-ink tabular-nums">
                = {formatKgDisplay(receivableMkg, { unit: true })}
              </div>
            </div>
          </div>
          <p className="border-t border-af-rule-subtle pt-2.5 text-af-faint">
            Symbols: Q = Ordered, R = Received, A = Accepted, H = Awaiting QA, J = Rejected.
            Rounded percentages are visual indicators only and never grant permission to close.
          </p>
        </div>
      </details>
    </section>
  );
}
