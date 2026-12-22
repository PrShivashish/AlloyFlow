import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useSession } from '../lib/session';

export function ServiceUnavailableBanner() {
  const {
    serviceUnavailable,
    serviceUnavailableMessage,
    loading,
    refreshSession,
  } = useSession();

  if (!serviceUnavailable) return null;

  return (
    <div
      role="alert"
      className="border-b border-af-error-border bg-af-error-soft px-4 py-3 text-sm text-af-ink"
    >
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-af-error" aria-hidden="true" />
          <div className="min-w-0">
            <span className="font-semibold text-af-error">Service unavailable. </span>
            <span>
              {serviceUnavailableMessage ??
                "We couldn't reach AlloyFlow. Check your connection and try again."}
            </span>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void refreshSession()}
          className="af-btn-danger min-h-[36px] shrink-0 px-3 py-1.5 text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {loading ? 'Checking…' : 'Retry'}
        </button>
      </div>
    </div>
  );
}
