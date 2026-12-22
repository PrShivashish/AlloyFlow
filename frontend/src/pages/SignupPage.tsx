import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ErrorSummary, type ErrorSummaryItem } from '../components/ErrorSummary';
import { CenteredPublicLayout } from '../components/PublicShell';
import { api, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';

export function SignupPage() {
  const { features, refreshSession } = useSession();
  const { navigate } = useRouter();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [summaryItems, setSummaryItems] = useState<ErrorSummaryItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const registrationDisabled = features?.registration_enabled === false;
  const demoEnabled = features?.demo_enabled !== false;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || registrationDisabled) return;

    const errs: Record<string, string> = {};
    const items: ErrorSummaryItem[] = [];

    if (!displayName.trim()) {
      errs.display_name = 'Enter your full name.';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Enter a valid work email address.';
    }
    if (password.length < 12) {
      errs.password = 'Use at least 12 characters for your password.';
    }
    if (confirmPassword !== password) {
      errs.confirm_password = 'Passwords do not match.';
    }

    const idMap: Record<string, string> = {
      display_name: 'signup-name',
      full_name: 'signup-name',
      email: 'signup-email',
      password: 'signup-password',
      confirm_password: 'signup-confirm-password',
      password_confirm: 'signup-confirm-password',
    };
    const labelMap: Record<string, string> = {
      display_name: 'Full name',
      full_name: 'Full name',
      email: 'Work email',
      password: 'Password',
      confirm_password: 'Confirm password',
      password_confirm: 'Confirm password',
    };

    for (const [k, msg] of Object.entries(errs)) {
      items.push({ fieldId: idMap[k], label: labelMap[k] ?? k, message: msg });
    }

    setFieldErrors(errs);
    setSummaryItems(items);
    setErrorMessage(null);
    setRequestId(null);

    if (items.length > 0) {
      document.getElementById(items[0].fieldId!)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.register({
        full_name: displayName.trim(),
        email: email.trim().toLowerCase(),
        password,
        password_confirm: confirmPassword,
      });

      if (res.authenticated && res.user) {
        await refreshSession();
        navigate('/app/orders', { replace: true });
        return;
      }

      setSuccessMessage(
        res.message ||
          (res.verification_required
            ? 'Your account was created. Check your work email for a verification link before signing in.'
            : 'Your account was created. You can sign in now.')
      );
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        if (err.isServiceUnavailable) {
          setErrorMessage("We couldn't reach AlloyFlow. Check your connection and try again.");
        } else if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setErrorMessage(
            err.retryAfter
              ? `Too many registration attempts. Please wait ${err.retryAfter} seconds and try again.`
              : 'Too many registration attempts. Please wait a moment and try again.'
          );
        } else {
          setErrorMessage(err.message);
          const nextFieldErrs: Record<string, string> = {};
          const nextItems: ErrorSummaryItem[] = [];
          for (const [k, msgs] of Object.entries(err.fieldErrors)) {
            if (msgs[0]) {
              nextFieldErrs[k] = msgs[0];
              nextItems.push({
                fieldId: idMap[k],
                label: labelMap[k] ?? k,
                message: msgs[0],
              });
            }
          }
          setFieldErrors(nextFieldErrs);
          setSummaryItems(nextItems);
        }
      } else {
        setErrorMessage('Could not create workspace. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenteredPublicLayout>
      <div className="af-panel p-6">
        <h1 className="text-xl font-semibold tracking-tight text-af-ink">
          Create your account
        </h1>
        <p className="mt-1 text-sm text-af-muted">
          Register first, then create your plant workspace after verification.
        </p>

        {registrationDisabled ? (
          <div className="mt-5 space-y-4">
            <ErrorSummary
              tone="warning"
              title="Self-service registration is disabled"
              message={
                demoEnabled
                  ? 'New workspace sign-ups are currently turned off in this environment. You can try the live demo or sign in with an invited account.'
                  : 'New workspace sign-ups are currently turned off in this environment. Sign in with an invited account.'
              }
              autoFocus={false}
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              {demoEnabled && (
                <Link to="/demo" className="af-btn-primary flex-1">
                  Explore live demo
                </Link>
              )}
              <Link
                to="/login"
                className={demoEnabled ? 'af-btn-secondary flex-1' : 'af-btn-primary flex-1'}
              >
                Sign in
              </Link>
            </div>
          </div>
        ) : successMessage ? (
          <div className="mt-5 space-y-4">
            <div role="status" className="af-note-primary flex items-start gap-2.5 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
              <p className="leading-relaxed text-af-ink">{successMessage}</p>
            </div>
            <Link to="/login" className="af-btn-primary min-h-[44px] w-full">
              Go to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            {(errorMessage || summaryItems.length > 0) && (
              <ErrorSummary
                title={errorMessage ? 'Could not create workspace' : 'Please review the following'}
                message={errorMessage ?? undefined}
                items={summaryItems}
                requestId={requestId}
              />
            )}

            <div>
              <label htmlFor="signup-name" className="af-label">
                Full name *
              </label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                value={displayName}
                disabled={submitting}
                onChange={(e) => setDisplayName(e.target.value)}
                aria-invalid={Boolean(fieldErrors.display_name)}
                className="af-input"
                placeholder="Priya Nair"
              />
              {fieldErrors.display_name && (
                <p className="mt-1 text-xs text-af-error">{fieldErrors.display_name}</p>
              )}
            </div>

            <div>
              <label htmlFor="signup-email" className="af-label">
                Work email *
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                value={email}
                disabled={submitting}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                className="af-input"
                placeholder="you@company.com"
              />
              {fieldErrors.email && (
                <p className="mt-1 text-xs text-af-error">{fieldErrors.email}</p>
              )}
            </div>

            <p className="text-xs leading-relaxed text-af-faint">
              After verifying your email address, sign in to create your plant workspace.
            </p>

            <div>
              <label htmlFor="signup-password" className="af-label">
                Password *
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  disabled={submitting}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.password)}
                  className="af-input pr-10"
                  placeholder="At least 12 characters"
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
              {fieldErrors.password && (
                <p className="mt-1 text-xs text-af-error">{fieldErrors.password}</p>
              )}
            </div>

            <div>
              <label htmlFor="signup-confirm-password" className="af-label">
                Confirm password *
              </label>
              <input
                id="signup-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                disabled={submitting}
                onChange={(e) => setConfirmPassword(e.target.value)}
                aria-invalid={Boolean(fieldErrors.confirm_password)}
                className="af-input"
                placeholder="Re-enter your password"
              />
              {fieldErrors.confirm_password && (
                <p className="mt-1 text-xs text-af-error">{fieldErrors.confirm_password}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="af-btn-primary min-h-[44px] w-full"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Creating account…</span>
                </>
              ) : (
                'Create account'
              )}
            </button>

            <p className="border-t border-af-rule-subtle pt-4 text-center text-xs text-af-muted">
              Already have an account?{' '}
              <Link to="/login" className="font-medium text-af-primary-ink hover:underline">
                Sign in
              </Link>
              {demoEnabled && (
                <>
                  {' · '}
                  <Link to="/demo" className="font-medium text-af-primary-ink hover:underline">
                    Live demo
                  </Link>
                </>
              )}
            </p>
          </form>
        )}
      </div>
    </CenteredPublicLayout>
  );
}
