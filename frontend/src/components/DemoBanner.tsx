import { AlertCircle, Beaker, CheckCircle2, LogOut, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError } from '../lib/api';
import { useRouter } from '../lib/router';
import { useSession } from '../lib/session';
import type { UserRole } from '../lib/types';
import { Modal } from './Modal';

const PERSONAS: Array<{ role: UserRole; label: string }> = [
  { role: 'BUYER', label: 'Buyer' },
  { role: 'STORES', label: 'Stores' },
  { role: 'QA', label: 'QA' },
];

interface DemoBannerError {
  message: string;
  requestId: string | null;
  retryRole?: UserRole;
  retryAction?: 'reset' | 'exit';
}

export function DemoBanner() {
  const { user, isDemo, demoEpoch, switchPersona, resetDemo, endDemo } = useSession();
  const { pathname, navigate } = useRouter();
  const [busyAction, setBusyAction] = useState<'switch' | 'reset' | 'exit' | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [bannerError, setBannerError] = useState<DemoBannerError | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Clear obsolete alerts whenever route or session context changes
  useEffect(() => {
    setBannerError(null);
    setStatusMsg(null);
  }, [pathname, demoEpoch]);

  if (!isDemo || !user) return null;

  const isBusy = busyAction !== null;
  const currentRoleLabel = PERSONAS.find((p) => p.role === user.role)?.label ?? user.role;

  const handleSwitch = async (role: UserRole) => {
    if (isBusy || role === user.role) return;
    const targetLabel = PERSONAS.find((p) => p.role === role)?.label ?? role;
    setBusyAction('switch');
    setBannerError(null);
    setStatusMsg(null);
    try {
      await switchPersona(role);
      setStatusMsg(`Switched to ${targetLabel} view.`);
    } catch (err) {
      setBannerError({
        message: `Couldn’t switch to ${targetLabel}. You’re still the ${currentRoleLabel}.`,
        requestId: err instanceof ApiError ? err.requestId : null,
        retryRole: role,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetConfirm = async () => {
    if (isBusy) return;
    setBusyAction('reset');
    setBannerError(null);
    setStatusMsg(null);
    try {
      await resetDemo();
      setConfirmResetOpen(false);
      setStatusMsg('Demo workspace reset to starting sample records.');
      navigate('/app/orders', { replace: true });
    } catch (err) {
      setBannerError({
        message:
          err instanceof ApiError
            ? err.message
            : 'Couldn’t reset the demo workspace. Please try again.',
        requestId: err instanceof ApiError ? err.requestId : null,
        retryAction: 'reset',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExit = async () => {
    if (isBusy) return;
    setBusyAction('exit');
    setBannerError(null);
    setStatusMsg(null);
    try {
      await endDemo();
      navigate('/', { replace: true });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <>
      <div
        role="region"
        aria-label="Interactive Demo Mode"
        className="border-b border-af-demo-border bg-af-demo-bg px-4 py-1.5 text-af-demo-ink sm:px-6 lg:px-8"
      >
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-ticket bg-af-inverse px-2 py-0.5 text-xs font-medium text-af-copper-bright">
              <Beaker className="h-3.5 w-3.5" aria-hidden="true" />
              Private demo
            </span>
            <p className="hidden text-xs text-af-demo-ink sm:inline">
              Isolated sample data. Switch role to test each handoff.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Switch demo persona"
              className="inline-flex rounded-control border border-af-demo-border bg-af-card p-0.5"
            >
              {PERSONAS.map((persona) => {
                const active = user.role === persona.role;
                return (
                  <button
                    key={persona.role}
                    type="button"
                    disabled={isBusy}
                    aria-pressed={active}
                    onClick={() => void handleSwitch(persona.role)}
                    className={`min-h-[30px] rounded-ticket px-2.5 py-0.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:px-3 ${
                      active
                        ? 'bg-af-primary text-af-on-primary'
                        : 'text-af-ink hover:bg-af-subtle'
                    }`}
                  >
                    {persona.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 border-l border-af-demo-border pl-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setBannerError(null);
                  setConfirmResetOpen(true);
                }}
                aria-label="Reset demo"
                className="inline-flex min-h-[30px] items-center gap-1 rounded-control border border-af-demo-border bg-af-card px-2 py-0.5 text-xs font-medium text-af-demo-ink transition-colors hover:bg-af-copper-soft disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {busyAction === 'reset' ? 'Resetting…' : 'Reset'}
                </span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleExit()}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-control border border-af-control bg-af-card px-2 py-0.5 text-xs font-medium text-af-ink transition-colors hover:bg-af-subtle disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busyAction === 'exit' ? 'Exiting…' : 'Exit demo'}</span>
              </button>
            </div>
          </div>
        </div>

        {bannerError && (
          <div
            role="alert"
            className="mx-auto mt-2 flex max-w-[1360px] flex-wrap items-start justify-between gap-2 rounded-control border border-af-error-border bg-af-error-soft px-3 py-2 text-xs text-af-ink"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-af-error" aria-hidden="true" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-medium text-af-error">{bannerError.message}</p>
                {bannerError.requestId && (
                  <p className="break-all font-mono text-[11px] text-af-muted">
                    Support ID: {bannerError.requestId}
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {bannerError.retryRole && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSwitch(bannerError.retryRole!)}
                  className="rounded-ticket border border-af-error-border bg-af-card px-2 py-1 text-xs font-semibold text-af-error hover:bg-af-subtle disabled:opacity-50"
                >
                  Retry
                </button>
              )}
              {bannerError.retryAction === 'reset' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmResetOpen(true)}
                  className="rounded-ticket border border-af-error-border bg-af-card px-2 py-1 text-xs font-semibold text-af-error hover:bg-af-subtle disabled:opacity-50"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => setBannerError(null)}
                aria-label="Dismiss error"
                className="inline-flex h-6 w-6 items-center justify-center rounded-ticket text-af-muted hover:bg-af-subtle hover:text-af-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {statusMsg && !bannerError && (
          <div
            role="status"
            className="mx-auto mt-1.5 flex max-w-[1360px] items-center gap-1.5 text-xs font-medium text-af-primary-ink"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
          </div>
        )}
      </div>

      <Modal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title="Reset demo workspace?"
        subtitle="Your isolated sample records will return to their initial state."
        disableClose={busyAction === 'reset'}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-af-muted">
            Any purchase orders, delivery receipts, inspections, and case resolutions you created in
            this demo session will be cleared and replaced with the starting sample dataset.
          </p>
          {bannerError && (
            <div role="alert" className="af-note-error space-y-1 text-xs">
              <p className="font-medium">{bannerError.message}</p>
              {bannerError.requestId && (
                <p className="break-all font-mono text-[11px] text-af-muted">
                  Support ID: {bannerError.requestId}
                </p>
              )}
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 border-t border-af-line pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={busyAction === 'reset'}
              onClick={() => setConfirmResetOpen(false)}
              className="af-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyAction === 'reset'}
              onClick={() => void handleResetConfirm()}
              className="af-btn-primary bg-af-copper hover:bg-af-copper-ink"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {busyAction === 'reset' ? 'Resetting…' : 'Confirm reset'}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
