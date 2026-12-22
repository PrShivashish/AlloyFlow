import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ErrorSummary } from '../components/ErrorSummary';
import { CenteredPublicLayout } from '../components/PublicShell';
import { api, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';

export function InviteAcceptPage() {
  const { search, navigate } = useRouter();
  const { refreshSession } = useSession();

  const [token, setToken] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(search);
    const raw = sp.get('token')?.trim() ?? '';
    if (raw) {
      setToken(raw);
      window.history.replaceState({}, '', '/invite');
    } else if (token === null) {
      setToken('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || !token) return;

    if (!displayName.trim()) {
      setErrorMessage('Enter your full name to complete your account.');
      setRequestId(null);
      return;
    }
    if (password.length < 12) {
      setErrorMessage('Use at least 12 characters for your password.');
      setRequestId(null);
      return;
    }
    if (confirmPassword !== password) {
      setErrorMessage('Passwords do not match.');
      setRequestId(null);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setRequestId(null);

    try {
      const res = await api.acceptInvitation({
        token,
        full_name: displayName.trim(),
        password,
        password_confirm: confirmPassword,
      });

      if (res.authenticated && res.user) {
        await refreshSession();
        navigate('/app/orders', { replace: true });
        return;
      }

      setSuccessMessage(res.message || 'Your invitation has been accepted. You can sign in now.');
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
              ? `Too many attempts. Please wait ${err.retryAfter} seconds before trying again.`
              : 'Too many attempts. Please wait a moment before trying again.'
          );
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage('Could not accept this invitation. The link may be invalid or expired.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenteredPublicLayout>
      <div className="af-panel p-6">
        <p className="text-sm font-medium text-af-copper">Team invitation</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-af-ink">
          Accept workspace invitation
        </h1>
        <p className="mt-1 text-sm text-af-muted">
          Finish setting up your profile to join your team&apos;s AlloyFlow workspace.
        </p>

        {token === '' ? (
          <div className="mt-5 space-y-4">
            <ErrorSummary
              title="Missing invitation link"
              message="This invitation link is missing its token. Open the full link from your invitation email."
              autoFocus={false}
            />
            <Link to="/login" className="af-btn-secondary min-h-[44px] w-full">
              Go to sign in
            </Link>
          </div>
        ) : successMessage ? (
          <div className="mt-5 space-y-4">
            <div role="status" className="af-note-primary flex items-start gap-2.5 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
              <p className="leading-relaxed text-af-ink">{successMessage}</p>
            </div>
            <Link to="/login" className="af-btn-primary min-h-[44px] w-full">
              Sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            {errorMessage && (
              <ErrorSummary
                title="Could not accept invitation"
                message={errorMessage}
                requestId={requestId}
              />
            )}

            <div>
              <label htmlFor="invite-name" className="af-label">
                Full name
              </label>
              <input
                id="invite-name"
                type="text"
                autoComplete="name"
                value={displayName}
                disabled={submitting}
                onChange={(e) => setDisplayName(e.target.value)}
                className="af-input"
                placeholder="Rohan Verma"
              />
            </div>

            <div>
              <label htmlFor="invite-password" className="af-label">
                Password
              </label>
              <div className="relative">
                <input
                  id="invite-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  disabled={submitting}
                  onChange={(e) => setPassword(e.target.value)}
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
              <label htmlFor="invite-confirm-password" className="af-label">
                Confirm password
              </label>
              <input
                id="invite-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                disabled={submitting}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="af-input"
                placeholder="Re-enter your password"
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
                  <span>Joining workspace…</span>
                </>
              ) : (
                'Join workspace'
              )}
            </button>

            <p className="border-t border-af-rule-subtle pt-4 text-center text-xs text-af-muted">
              Already joined?{' '}
              <Link to="/login" className="font-medium text-af-primary-ink hover:underline">
                Sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </CenteredPublicLayout>
  );
}
