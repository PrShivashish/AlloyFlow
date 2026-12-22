import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ErrorSummary } from '../components/ErrorSummary';
import { CenteredPublicLayout } from '../components/PublicShell';
import { api, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';

export function ResetPasswordPage() {
  const { search } = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(search);
    const raw = sp.get('token')?.trim() ?? '';
    if (raw) {
      setToken(raw);
      window.history.replaceState({}, '', '/reset-password');
    } else if (token === null) {
      setToken('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || !token) return;

    if (newPassword.length < 12) {
      setErrorMessage('Use at least 12 characters for your new password.');
      setRequestId(null);
      return;
    }
    if (confirmPassword !== newPassword) {
      setErrorMessage('Passwords do not match.');
      setRequestId(null);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setRequestId(null);

    try {
      await api.resetPassword(token, newPassword, confirmPassword);
      setSuccess(true);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        if (err.isServiceUnavailable) {
          setErrorMessage("We couldn't reach AlloyFlow. Check your connection and try again.");
        } else if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setErrorMessage(
            err.retryAfter
              ? `Too many attempts. Please wait ${err.retryAfter} seconds before trying again.`
              : 'Too many attempts. Please wait a moment before trying again.'
          );
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage('Could not reset your password. The link may be expired or invalid.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenteredPublicLayout>
      <div className="af-panel p-6">
        <h1 className="text-xl font-semibold tracking-tight text-af-ink">
          Choose a new password
        </h1>
        <p className="mt-1 text-sm text-af-muted">
          Set a strong password with at least 12 characters.
        </p>

        {token === '' ? (
          <div className="mt-5 space-y-4">
            <ErrorSummary
              title="Missing reset link"
              message="This password reset link is missing its token. Request a new link to continue."
              autoFocus={false}
            />
            <Link to="/forgot-password" className="af-btn-primary min-h-[44px] w-full">
              Request a new reset link
            </Link>
          </div>
        ) : success ? (
          <div className="mt-5 space-y-4">
            <div role="status" className="af-note-primary flex items-start gap-2.5 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
              <p className="leading-relaxed text-af-ink">
                Your password has been updated. You can sign in with your new password now.
              </p>
            </div>
            <Link to="/login" className="af-btn-primary min-h-[44px] w-full">
              Sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            {errorMessage && (
              <ErrorSummary
                title="Could not reset password"
                message={errorMessage}
                requestId={requestId}
              />
            )}

            <div>
              <label htmlFor="reset-password" className="af-label">
                New password
              </label>
              <div className="relative">
                <input
                  id="reset-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  disabled={submitting}
                  onChange={(e) => setNewPassword(e.target.value)}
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
            </div>

            <div>
              <label htmlFor="reset-confirm-password" className="af-label">
                Confirm new password
              </label>
              <input
                id="reset-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                disabled={submitting}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="af-input"
                placeholder="Re-enter your new password"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || token === null}
              className="af-btn-primary min-h-[44px] w-full"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Updating password…</span>
                </>
              ) : (
                'Update password'
              )}
            </button>

            <p className="border-t border-af-rule-subtle pt-4 text-center text-xs text-af-muted">
              <Link to="/login" className="font-medium text-af-primary-ink hover:underline">
                Back to sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </CenteredPublicLayout>
  );
}
