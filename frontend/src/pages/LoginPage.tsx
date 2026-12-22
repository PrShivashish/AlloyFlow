import { ClipboardCheck, Eye, EyeOff, Loader2, Scale } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { AlloyFlowLogo } from '../components/AppShell';
import { ErrorSummary } from '../components/ErrorSummary';
import { api, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';

export function LoginPage() {
  const {
    user,
    features,
    login,
    sessionExpiredNotice,
    clearExpiredNotice,
    logoutWarning,
    clearLogoutWarning,
  } = useSession();
  const { navigate } = useRouter();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorTitle, setErrorTitle] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const registrationEnabled = features?.registration_enabled !== false;
  const demoEnabled = features?.demo_enabled !== false;

  // Ensure CSRF cookie is initialized on entry
  useEffect(() => {
    void api.getSession().catch(() => {});
  }, []);

  useEffect(() => {
    if (user) {
      navigate('/app/orders', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setErrorTitle('Credentials required');
      setErrorMessage('Enter both your username or work email and password to sign in.');
      setRequestId(null);
      return;
    }

    setSubmitting(true);
    setErrorTitle(null);
    setErrorMessage(null);
    setRequestId(null);
    clearExpiredNotice();
    clearLogoutWarning();

    try {
      await login(trimmedUser, password);
      navigate('/app/orders', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setErrorTitle('Too many sign-in attempts');
          const waitText = err.retryAfter
            ? ` Please wait ${err.retryAfter} seconds before trying again.`
            : ' Please wait a moment before trying again.';
          setErrorMessage(`Sign-in is temporarily rate limited.${waitText}`);
        } else if (
          err.isNetworkError ||
          err.isTimeout ||
          err.status === 502 ||
          err.status === 503 ||
          err.status === 504
        ) {
          setErrorTitle('Service unavailable');
          setErrorMessage("We couldn't reach AlloyFlow. Check your connection and try again.");
        } else if (err.code === 'INVALID_CREDENTIALS' || err.status === 401) {
          setErrorTitle('Sign-in failed');
          setErrorMessage('The email or password you entered is incorrect.');
        } else if (err.code === 'CSRF_FAILED') {
          setErrorTitle('Session token refreshed');
          setErrorMessage('Your security token expired. Please submit the form again.');
          void api.getSession().catch(() => {});
        } else {
          setErrorTitle('Sign-in failed');
          setErrorMessage(err.message);
        }
      } else {
        setErrorTitle('Service unavailable');
        setErrorMessage("We couldn't reach AlloyFlow. Check your connection and try again.");
      }
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-af-paper text-af-ink lg:grid lg:grid-cols-12">
      {/* Left dark operational plate (desktop) */}
      <aside className="af-on-dark hidden border-r border-af-inverse-border bg-af-inverse text-af-inverse-ink lg:col-span-5 lg:flex lg:flex-col lg:justify-between lg:p-10 xl:p-12">
        <Link to="/" className="w-fit rounded-control py-1">
          <AlloyFlowLogo light />
        </Link>

        <div className="max-w-md space-y-5">
          <p className="text-sm font-medium text-af-copper-bright">
            Weighbridge &amp; receipt ledger
          </p>
          <h1 className="text-2xl font-semibold leading-snug tracking-tight text-af-inverse-ink xl:text-3xl">
            Every kilogram accounted for, from PO issue to final closure.
          </h1>
          <p className="text-sm leading-relaxed text-af-inverse-muted">
            One shared workspace for buyers, stores teams, and quality inspectors to track
            deliveries, weighbridge differences, inspections, and open follow-up cases.
          </p>
          <dl className="grid grid-cols-1 gap-4 border-t border-af-inverse-rule/60 pt-5 text-sm text-af-inverse-muted">
            <div className="flex items-start gap-2.5">
              <Scale
                className="mt-0.5 h-4 w-4 shrink-0 text-af-copper-bright"
                aria-hidden="true"
              />
              <div>
                <dt className="font-medium text-af-inverse-ink">Clear quantity tracking</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-af-inverse-muted">
                  Ordered, received, accepted, pending, and rejected totals stay aligned.
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <ClipboardCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-af-copper-bright"
                aria-hidden="true"
              />
              <div>
                <dt className="font-medium text-af-inverse-ink">Role-focused handoffs</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-af-inverse-muted">
                  Each team sees the exact orders and exceptions waiting for action.
                </dd>
              </div>
            </div>
          </dl>
        </div>

        <p className="text-xs text-af-inverse-muted">
          AlloyFlow · Order &amp; delivery reconciliation
        </p>
      </aside>

      {/* Sign-in form column */}
      <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10 sm:px-6 lg:col-span-7 lg:min-h-0">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden">
            <Link to="/" className="inline-block rounded-control py-1">
              <AlloyFlowLogo />
            </Link>
          </div>

          <div className="af-panel p-6">
            <div className="mb-6">
              <h2 className="text-xl font-semibold tracking-tight text-af-ink">
                Sign in to AlloyFlow
              </h2>
              <p className="mt-1 text-sm text-af-muted">
                Use your username or work email to open your plant work queue.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {logoutWarning && !errorTitle && (
                <ErrorSummary
                  tone="warning"
                  title="Sign-out notice"
                  message={logoutWarning}
                />
              )}

              {sessionExpiredNotice && !errorTitle && !logoutWarning && (
                <ErrorSummary
                  tone="warning"
                  title="Your session has expired"
                  message="For security, your previous workspace state was cleared. Sign in again to reload current records."
                />
              )}

              {errorTitle && (
                <ErrorSummary
                  title={errorTitle}
                  message={errorMessage ?? undefined}
                  requestId={requestId}
                />
              )}

              <div>
                <label htmlFor="login-username" className="af-label">
                  Username or work email
                </label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  disabled={submitting}
                  onChange={(e) => setUsername(e.target.value)}
                  className="af-input"
                  placeholder="you@company.com or username"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="login-password"
                    className="text-sm font-medium text-af-ink"
                  >
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-af-primary-ink hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    disabled={submitting}
                    onChange={(e) => setPassword(e.target.value)}
                    className="af-input pr-10"
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-af-muted transition-colors hover:text-af-ink"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="af-btn-primary min-h-[44px] w-full"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  'Sign in'
                )}
              </button>
            </form>

            {(registrationEnabled || demoEnabled) && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-af-rule-subtle pt-4 text-xs text-af-muted">
                {registrationEnabled && (
                  <Link to="/signup" className="font-medium text-af-primary-ink hover:underline">
                    Create a workspace
                  </Link>
                )}
                {demoEnabled && (
                  <Link to="/demo" className="font-medium text-af-primary-ink hover:underline">
                    Try the live demo
                  </Link>
                )}
              </div>
            )}

            <p className="mt-4 text-xs leading-relaxed text-af-faint">
              Demo workspaces use synthetic sample data only. Contact your site administrator if
              you need employee account access.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
