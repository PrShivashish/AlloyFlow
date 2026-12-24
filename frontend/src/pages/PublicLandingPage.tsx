import { ArrowRight, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { ErrorSummary } from '../components/ErrorSummary';
import { PublicHeader } from '../components/PublicShell';
import { ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';

interface ReplayCheckpoint {
  id: string;
  step: string;
  label: string;
  version: string;
  status: string;
  tone: 'copper' | 'primary';
  ordered: string;
  received: string;
  accepted: string;
  rejected: string;
  outstanding: string;
  awaitingQa: string;
  openCases: string;
  acceptedRatio: number;
  noteTitle: string;
  noteBody: string;
  receiptRef: string;
}

const REPLAY_CHECKPOINTS: ReplayCheckpoint[] = [
  {
    id: 'qa-decision',
    step: '01',
    label: 'QA decision',
    version: 'v3',
    status: 'Closure blocked',
    tone: 'copper',
    ordered: '4,500.000',
    received: '4,500.000',
    accepted: '4,400.000',
    rejected: '100.000',
    outstanding: '100.000',
    awaitingQa: '0.000',
    openCases: '1 open case',
    acceptedRatio: 4400 / 4500,
    noteTitle: '100.000 kg still due',
    noteBody:
      'Stores can receive another 100.000 kg. The buyer also needs to resolve the off-grade material case.',
    receiptRef: 'TEST-W-01',
  },
  {
    id: 'replacement-accepted',
    step: '02',
    label: 'Replacement accepted',
    version: 'v5',
    status: 'Closure blocked',
    tone: 'copper',
    ordered: '4,500.000',
    received: '4,600.000',
    accepted: '4,500.000',
    rejected: '100.000',
    outstanding: '0.000',
    awaitingQa: '0.000',
    openCases: '1 open case',
    acceptedRatio: 1,
    noteTitle: 'The weight is right. One case is still open',
    noteBody:
      'QA accepted the replacement (TEST-W-02). Resolve the discrepancy case before closing.',
    receiptRef: 'TEST-W-02',
  },
  {
    id: 'case-resolved',
    step: '03',
    label: 'Case resolved',
    version: 'v6',
    status: 'Ready to close',
    tone: 'primary',
    ordered: '4,500.000',
    received: '4,600.000',
    accepted: '4,500.000',
    rejected: '100.000',
    outstanding: '0.000',
    awaitingQa: '0.000',
    openCases: '0 open cases',
    acceptedRatio: 1,
    noteTitle: 'Buyer can close this order',
    noteBody: 'Resolving the case left accepted and received quantities unchanged.',
    receiptRef: 'Case resolved',
  },
  {
    id: 'order-closed',
    step: '04',
    label: 'Order closed',
    version: 'v7',
    status: 'Closed',
    tone: 'primary',
    ordered: '4,500.000',
    received: '4,600.000',
    accepted: '4,500.000',
    rejected: '100.000',
    outstanding: '0.000',
    awaitingQa: '0.000',
    openCases: '0 open cases',
    acceptedRatio: 1,
    noteTitle: 'Order closed and read-only',
    noteBody:
      'The plant received 4,600.000 kg across two deliveries. Only 4,500.000 kg counted toward fulfillment.',
    receiptRef: 'Final ledger',
  },
];

export function PublicLandingPage() {
  const { features, startDemo, logoutWarning, clearLogoutWarning } = useSession();
  const { navigate } = useRouter();
  const [startingDemo, setStartingDemo] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const demoDisabled = features?.demo_enabled === false;
  const registrationEnabled = import.meta.env.VITE_PUBLIC_DEMO !== 'true' && features?.registration_enabled !== false;
  const checkpoint = REPLAY_CHECKPOINTS[activeIndex];

  const handleExploreDemo = async (openPoNumber?: string) => {
    if (startingDemo || demoDisabled) return;
    setStartingDemo(true);
    setDemoError(null);
    setRequestId(null);
    clearLogoutWarning();

    try {
      await startDemo();
      if (openPoNumber) {
        try {
          sessionStorage.setItem('af_open_po_number', openPoNumber);
        } catch {
          // ignore storage errors
        }
      }
      navigate('/app/orders', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        if (err.isServiceUnavailable) {
          setDemoError("We couldn't reach AlloyFlow. Check your connection and try again.");
        } else if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setDemoError(
            err.retryAfter
              ? `Too many demo starts. Please wait ${err.retryAfter} seconds and try again.`
              : 'Too many demo starts. Please wait a moment and try again.'
          );
        } else {
          setDemoError(err.message);
        }
      } else {
        setDemoError('Could not launch the demo workspace right now. Please try again.');
      }
    } finally {
      setStartingDemo(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-af-paper text-af-ink">
      <PublicHeader showDemoBadge={!demoDisabled} />

      <main className="flex-1">
        {/* Hero section — split editorial layout with weighbridge drawing plate */}
        <section className="border-b border-af-line bg-af-paper">
          <div className="mx-auto max-w-[1176px] px-4 py-8 sm:px-6 sm:py-12 lg:py-14">
            {logoutWarning && (
              <div className="mb-6 max-w-xl">
                <ErrorSummary
                  tone="warning"
                  title="Sign-out notice"
                  message={logoutWarning}
                />
              </div>
            )}

            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-[5%]">
              <div className="min-w-0 space-y-5">
                <p className="text-sm font-medium text-af-copper">
                  Purchase order <span className="font-mono">AF-1056</span>
                </p>

                <h1
                  className="min-w-0 break-words font-semibold text-af-ink"
                  style={{
                    fontSize: 'clamp(2.25rem, 4.4vw, 3.65rem)',
                    lineHeight: 1.06,
                    letterSpacing: '-0.04em',
                    textWrap: 'balance',
                  }}
                >
                  The truck arrived. Can we close the order?
                </h1>

                <p className="max-w-[52ch] text-base leading-relaxed text-af-muted">
                  Stores received 4,500 kg. QA rejected 100 kg. What still needs to happen before
                  the buyer can close the order?
                </p>

                {demoError && (
                  <div className="max-w-lg">
                    <ErrorSummary
                      title="Could not open demo workspace"
                      message={demoError}
                      requestId={requestId}
                    />
                  </div>
                )}

                {demoDisabled && (
                  <div role="status" className="af-note-copper max-w-lg text-sm">
                    The interactive demo is currently turned off in this environment. You can sign
                    in{registrationEnabled ? ' or create a workspace' : ''} below.
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={startingDemo || demoDisabled}
                    onClick={() => void handleExploreDemo()}
                    className="af-btn-primary min-h-[44px] whitespace-nowrap px-5"
                  >
                    {startingDemo ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Starting demo…</span>
                      </>
                    ) : (
                      <>
                        <span>Explore live demo</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  {import.meta.env.VITE_PUBLIC_DEMO !== 'true' && (<Link to="/login" className="af-btn-secondary min-h-[44px] px-5">
                    Sign in
                  </Link>)}
                </div>

                <p className="text-xs text-af-faint">
                  Private demo with isolated sample data. No sign-up required; reset anytime.
                </p>
              </div>

              {/* Technical weighbridge plate */}
              <figure className="af-on-dark w-full rounded-[6px] bg-af-inverse-plate p-4 text-af-inverse-ink sm:p-5">
                <WeighbridgeDrawing />
                <figcaption className="mt-3 space-y-1.5 border-t border-af-inverse-rule/60 pt-3 text-xs tabular-nums">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-af-inverse-muted">
                      First load · <span className="font-mono text-af-inverse-ink">TEST-W-01</span>
                    </span>
                    <span className="font-mono font-medium text-af-copper-bright">
                      4,500.000 kg net
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-af-inverse-muted">
                    <span>Gross 12,300.000 kg</span>
                    <span>Tare 7,800.000 kg</span>
                  </div>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* Illustrative 4-checkpoint AF-1056 replay */}
        <section
          aria-labelledby="replay-heading"
          className="mx-auto max-w-[1176px] px-4 py-10 sm:px-6 sm:py-14"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-5">
            <div>
              <h2 id="replay-heading" className="text-xl font-semibold tracking-tight text-af-ink sm:text-2xl">
                How <span className="font-mono">AF-1056</span> settles across four checkpoints
              </h2>
              <p className="mt-1 text-sm text-af-muted">
                Illustrative replay · Sample data not connected to your workspace
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-af-faint">
                Grade <span className="font-mono text-af-ink">CPC-98</span> · Unit kg
              </span>
              {!demoDisabled && (
                <button
                  type="button"
                  disabled={startingDemo}
                  onClick={() => void handleExploreDemo('AF-1056')}
                  className="text-sm font-medium text-af-primary underline decoration-af-primary-border underline-offset-4 transition-colors hover:text-af-primary-hover hover:decoration-af-primary disabled:opacity-50"
                >
                  Try AF-1056 from the first delivery
                </button>
              )}
            </div>
          </div>

          <div className="af-panel overflow-hidden">
            {/* Checkpoint step strip — flat hairline controls, no nested cards */}
            <div
              role="group"
              aria-label="Purchase order AF-1056 replay checkpoints"
              className="grid grid-cols-1 border-b border-af-line bg-af-subtle sm:grid-cols-2 lg:grid-cols-4"
            >
              {REPLAY_CHECKPOINTS.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveIndex(idx)}
                    className={`group flex min-h-[56px] flex-col items-start justify-center border-b-2 px-4 py-3 text-left transition-colors sm:odd:border-r sm:odd:border-r-af-line lg:border-r lg:border-r-af-line lg:last:border-r-0 ${
                      isActive
                        ? 'border-b-af-primary bg-af-card text-af-ink'
                        : 'border-b-transparent bg-af-subtle text-af-muted hover:bg-af-hover hover:text-af-ink'
                    }`}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="font-mono text-xs text-af-faint tabular-nums">
                        {item.step}
                      </span>
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isActive ? 'text-af-primary-ink' : 'text-af-faint'
                        }`}
                      >
                        {item.version}
                      </span>
                    </span>
                    <span className="mt-0.5 text-sm font-medium">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active checkpoint ledger readout */}
            <div className="space-y-6 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-af-rule-subtle pb-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-mono text-sm font-semibold text-af-ink">
                    AF-1056
                  </span>
                  <span className="font-mono text-xs text-af-faint tabular-nums">
                    {checkpoint.version}
                  </span>
                  <span className="text-xs text-af-muted">· {checkpoint.receiptRef}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded-ticket border px-2 py-0.5 text-xs font-medium ${
                      checkpoint.tone === 'copper'
                        ? 'border-af-copper-border bg-af-copper-soft text-af-copper-ink'
                        : 'border-af-primary-border bg-af-primary-soft text-af-primary-ink'
                    }`}
                  >
                    {checkpoint.status}
                  </span>
                  <span className="inline-flex items-center rounded-ticket border border-af-line bg-af-subtle px-2 py-0.5 text-xs font-medium text-af-muted tabular-nums">
                    {checkpoint.openCases}
                  </span>
                </div>
              </div>

              {/* Quantity ledger strip */}
              <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
                <LedgerFigure label="Ordered (kg)" value={checkpoint.ordered} />
                <LedgerFigure label="Received (kg)" value={checkpoint.received} />
                <LedgerFigure
                  label="Accepted (kg)"
                  value={checkpoint.accepted}
                  highlight={checkpoint.accepted === '4,500.000' ? 'primary' : undefined}
                />
                <LedgerFigure
                  label="Rejected (kg)"
                  value={checkpoint.rejected}
                  highlight="copper"
                />
                <LedgerFigure
                  label="Outstanding (kg)"
                  value={checkpoint.outstanding}
                  highlight={checkpoint.outstanding === '0.000' ? 'primary' : 'copper'}
                />
              </dl>

              {/* Compositor-only fulfillment bar (scaleX, never animating width) */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-af-muted tabular-nums">
                  <span>Fulfillment progress (accepted against 4,500.000 kg ordered)</span>
                  <span>
                    Awaiting QA: <strong className="font-medium text-af-ink">{checkpoint.awaitingQa} kg</strong>
                  </span>
                </div>
                <div className="af-ledger-track" aria-hidden="true">
                  <div
                    className="af-ledger-fill"
                    style={{ transform: `scaleX(${Math.min(1, checkpoint.acceptedRatio)})` }}
                  />
                </div>
              </div>

              {/* Checkpoint operational note */}
              <div
                aria-live="polite"
                className={
                  checkpoint.tone === 'copper' ? 'af-note-copper text-sm' : 'af-note-primary text-sm'
                }
              >
                <p className="font-semibold text-af-ink">{checkpoint.noteTitle}</p>
                <p className="mt-1 leading-relaxed">{checkpoint.noteBody}</p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-af-line bg-af-paper py-6">
        <div className="mx-auto flex max-w-[1176px] flex-wrap items-center justify-between gap-4 px-4 text-xs text-af-faint sm:px-6">
          <span>AlloyFlow · Order, weighbridge receipt, and quality reconciliation</span>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-4">
            <Link to="/demo" className="text-af-muted transition-colors hover:text-af-ink hover:underline">
              Live demo
            </Link>
            {import.meta.env.VITE_PUBLIC_DEMO !== 'true' && (<Link to="/login" className="text-af-muted transition-colors hover:text-af-ink hover:underline">
              Sign in
            </Link>)}
            {registrationEnabled && (
              <Link to="/signup" className="text-af-muted transition-colors hover:text-af-ink hover:underline">
                Create account
              </Link>
            )}
          </nav>
        </div>
      </footer>
    </div>
  );
}

function LedgerFigure({
  label,
  value,
  highlight,
}: {
  label: string;
  value: string;
  highlight?: 'primary' | 'copper';
}) {
  const valueClass =
    highlight === 'primary'
      ? 'text-af-primary-ink'
      : highlight === 'copper'
        ? 'text-af-copper-ink'
        : 'text-af-ink';

  return (
    <div className="min-w-0">
      <dt className="text-xs text-af-muted">{label}</dt>
      <dd className={`mt-1 text-xl font-semibold leading-tight tracking-tight tabular-nums ${valueClass}`}>
        {value}
      </dd>
    </div>
  );
}

function WeighbridgeDrawing() {
  return (
    <svg
      viewBox="0 0 560 300"
      role="img"
      aria-label="Technical side view of a bulk material truck on a weighbridge"
      className="block h-auto w-full"
    >
      <defs>
        <pattern id="af-blueprint-grid" width="28" height="28" patternUnits="userSpaceOnUse">
          <path
            d="M 28 0 L 0 0 0 28"
            fill="none"
            stroke="#294742"
            strokeWidth="0.75"
          />
        </pattern>
      </defs>

      {/* Blueprint grid field */}
      <rect x="0" y="0" width="560" height="300" fill="url(#af-blueprint-grid)" />

      {/* Center vertical datum axis */}
      <line
        x1="280"
        y1="16"
        x2="280"
        y2="284"
        stroke="#49625D"
        strokeWidth="1"
        strokeDasharray="6 4 2 4"
      />

      {/* Top overall dimension line */}
      <g stroke="#8AA39E" strokeWidth="1">
        <line x1="88" y1="36" x2="472" y2="36" />
        <line x1="88" y1="28" x2="88" y2="44" />
        <line x1="472" y1="28" x2="472" y2="44" />
        <path d="M96 33 L88 36 L96 39" fill="none" />
        <path d="M464 33 L472 36 L464 39" fill="none" />
      </g>
      <rect x="234" y="25" width="92" height="22" fill="#1C3834" />
      <text
        x="280"
        y="40"
        textAnchor="middle"
        fill="#C7DAD6"
        fontSize="11"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        WB-DECK 18m
      </text>

      {/* Bulk material heap (copper highlight on dark plate) */}
      <path
        d="M118 112 Q165 76 226 84 Q276 68 328 96 L354 112 Z"
        fill="#FF985B"
        fillOpacity="0.24"
        stroke="#FF985B"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Internal hatch contours in heap */}
      <path
        d="M160 112 L196 89 M200 112 L238 86 M240 112 L278 85 M280 112 L316 94"
        stroke="#FF985B"
        strokeOpacity="0.5"
        strokeWidth="1"
      />

      {/* Truck hopper / dump body */}
      <path
        d="M106 112 L360 112 L352 178 L114 178 Z"
        fill="#132D2A"
        stroke="#F4F3E9"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Hopper structural ribs */}
      <g stroke="#C7DAD6" strokeWidth="1" strokeOpacity="0.65">
        <line x1="158" y1="112" x2="162" y2="178" />
        <line x1="208" y1="112" x2="210" y2="178" />
        <line x1="258" y1="112" x2="258" y2="178" />
        <line x1="308" y1="112" x2="304" y2="178" />
      </g>
      <line x1="110" y1="124" x2="357" y2="124" stroke="#F4F3E9" strokeWidth="1" strokeOpacity="0.5" />

      {/* Chassis frame */}
      <rect
        x="110"
        y="178"
        width="344"
        height="14"
        rx="2"
        fill="#132D2A"
        stroke="#F4F3E9"
        strokeWidth="1.5"
      />

      {/* Truck cab */}
      <path
        d="M368 184 L368 118 L420 118 L446 150 L458 158 L458 184 Z"
        fill="#132D2A"
        stroke="#F4F3E9"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Cab window */}
      <path
        d="M378 128 L415 128 L434 152 L378 152 Z"
        fill="#1C3834"
        stroke="#C7DAD6"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {/* Door line & mirror */}
      <line x1="398" y1="152" x2="398" y2="180" stroke="#C7DAD6" strokeWidth="1" />
      <rect x="448" y="138" width="6" height="16" fill="#132D2A" stroke="#C7DAD6" strokeWidth="1" />
      {/* Cab step bumper */}
      <rect x="454" y="180" width="12" height="12" rx="1" fill="#132D2A" stroke="#F4F3E9" strokeWidth="1.5" />

      {/* Wheels (rear tandem + front steer) */}
      {[156, 204, 304, 412].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="196" r="22" fill="#132D2A" stroke="#F4F3E9" strokeWidth="2" />
          <circle cx={cx} cy="196" r="11" fill="#1C3834" stroke="#C7DAD6" strokeWidth="1.25" />
          <circle cx={cx} cy="196" r="3" fill="#F4F3E9" />
        </g>
      ))}

      {/* Weighbridge copper deck plate */}
      <rect x="74" y="218" width="412" height="10" rx="1" fill="#FF985B" />
      {/* Ramp approaches */}
      <polygon points="36,228 74,218 74,228" fill="#33524C" stroke="#C7DAD6" strokeWidth="1" />
      <polygon points="486,218 524,228 486,228" fill="#33524C" stroke="#C7DAD6" strokeWidth="1" />

      {/* Load cell assemblies under deck */}
      {[118, 280, 442].map((cx) => (
        <g key={cx}>
          <rect
            x={cx - 12}
            y="228"
            width="24"
            height="14"
            fill="#132D2A"
            stroke="#FF985B"
            strokeWidth="1.4"
          />
          <line x1={cx} y1="228" x2={cx} y2="242" stroke="#FF985B" strokeWidth="1" strokeOpacity="0.6" />
        </g>
      ))}

      {/* Concrete pit foundation line */}
      <line x1="28" y1="242" x2="532" y2="242" stroke="#8AA39E" strokeWidth="1.5" />
      <g stroke="#49625D" strokeWidth="1">
        <line x1="60" y1="242" x2="48" y2="256" />
        <line x1="120" y1="242" x2="108" y2="256" />
        <line x1="180" y1="242" x2="168" y2="256" />
        <line x1="240" y1="242" x2="228" y2="256" />
        <line x1="300" y1="242" x2="288" y2="256" />
        <line x1="360" y1="242" x2="348" y2="256" />
        <line x1="420" y1="242" x2="408" y2="256" />
        <line x1="480" y1="242" x2="468" y2="256" />
      </g>
    </svg>
  );
}
