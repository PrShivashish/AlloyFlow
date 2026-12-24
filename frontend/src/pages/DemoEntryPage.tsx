import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { ErrorSummary } from '../components/ErrorSummary';
import { CenteredPublicLayout } from '../components/PublicShell';
import { ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';

export function DemoEntryPage() {
  const { features, startDemo } = useSession();
  const { navigate } = useRouter();
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const demoDisabled = features?.demo_enabled === false;
  const registrationEnabled = import.meta.env.VITE_PUBLIC_DEMO !== 'true' && features?.registration_enabled !== false;

  const handleLaunch = async () => {
    if (starting || demoDisabled) return;
    setStarting(true);
    setErrorMsg(null);
    setRequestId(null);

    try {
      await startDemo();
      navigate('/app/orders', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        if (err.isServiceUnavailable) {
          setErrorMsg("We couldn't reach AlloyFlow. Check your connection and try again.");
        } else if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setErrorMsg(
            err.retryAfter
              ? `Too many demo starts. Please wait ${err.retryAfter} seconds and try again.`
              : 'Too many demo starts. Please wait a moment and try again.'
          );
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg('Could not launch the demo workspace. Please try again.');
      }
    } finally {
      setStarting(false);
    }
  };

  return (
    <CenteredPublicLayout>
      <div className="af-panel p-6">
        <p className="text-sm font-medium text-af-copper">Private demo</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-af-ink">
          Interactive live demo
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-af-muted">
          Explore AlloyFlow with preloaded sample purchase orders, deliveries, quality checks, and
          discrepancy cases in your own private session.
        </p>

        {demoDisabled ? (
          <div className="mt-5 space-y-4">
            <ErrorSummary
              tone="warning"
              title="Live demo is currently disabled"
              message={
                registrationEnabled
                  ? 'Interactive demo workspaces are turned off in this environment. Sign in with an existing account or create a workspace.'
                  : 'Interactive demo workspaces are turned off in this environment. Sign in with an existing account.'
              }
              autoFocus={false}
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              {import.meta.env.VITE_PUBLIC_DEMO !== 'true' && (<Link to="/login" className="af-btn-primary flex-1">
                Sign in
              </Link>)}
              {registrationEnabled && (
                <Link to="/signup" className="af-btn-secondary flex-1">
                  Create workspace
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <ul className="space-y-2 border-y border-af-rule-subtle bg-af-subtle/60 px-3 py-3 text-sm text-af-ink">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
                <span>Switch freely between Buyer, Stores, and QA views</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
                <span>Changes stay isolated to your session</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
                <span>Reset sample data back to the start anytime</span>
              </li>
            </ul>

            {errorMsg && (
              <ErrorSummary
                title="Could not start demo"
                message={errorMsg}
                requestId={requestId}
              />
            )}

            <button
              type="button"
              disabled={starting}
              onClick={() => void handleLaunch()}
              className="af-btn-primary min-h-[44px] w-full"
            >
              {starting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Launching demo workspace…</span>
                </>
              ) : (
                <>
                  <span>Launch live demo</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>

            {import.meta.env.VITE_PUBLIC_DEMO !== 'true' && (<p className="border-t border-af-rule-subtle pt-4 text-center text-xs text-af-muted">
              Already have an account?{' '}
              {import.meta.env.VITE_PUBLIC_DEMO !== 'true' && (<Link to="/login" className="font-medium text-af-primary-ink hover:underline">
                Sign in
              </Link>)}
              {registrationEnabled && (
                <>
                  {' · '}
                  <Link to="/signup" className="font-medium text-af-primary-ink hover:underline">
                    Create workspace
                  </Link>
                </>
              )}
            </p>)}
          </div>
        )}
      </div>
    </CenteredPublicLayout>
  );
}
