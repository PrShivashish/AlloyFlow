import { Check, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ErrorSummary } from '../components/ErrorSummary';
import { CenteredPublicLayout } from '../components/PublicShell';
import { api, ApiError } from '../lib/api';
import { Link } from '../lib/router';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrorMessage('Enter a valid work email address.');
      setRequestId(null);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setRequestId(null);

    try {
      await api.forgotPassword(trimmed);
      setSubmitted(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        if (err.isServiceUnavailable) {
          setErrorMessage("We couldn't reach AlloyFlow. Check your connection and try again.");
        } else if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setErrorMessage(
            err.retryAfter
              ? `Too many requests. Please wait ${err.retryAfter} seconds before trying again.`
              : 'Too many requests. Please wait a moment before trying again.'
          );
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage('Could not process your request right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenteredPublicLayout>
      <div className="af-panel p-6">
        <h1 className="text-xl font-semibold tracking-tight text-af-ink">
          Reset your password
        </h1>
        <p className="mt-1 text-sm text-af-muted">
          Enter the work email associated with your account and we will send reset instructions.
        </p>

        {submitted ? (
          <div className="mt-5 space-y-4">
            <div role="status" className="af-note-primary flex items-start gap-2.5 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
              <p className="leading-relaxed text-af-ink">
                If an account matches that email address, reset instructions will be sent when
                email delivery is configured. Check your inbox and spam folder.
              </p>
            </div>
            <Link to="/login" className="af-btn-primary min-h-[44px] w-full">
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            {errorMessage && (
              <ErrorSummary
                title="Could not send reset link"
                message={errorMessage}
                requestId={requestId}
              />
            )}

            <div>
              <label htmlFor="forgot-email" className="af-label">
                Work email
              </label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                value={email}
                disabled={submitting}
                onChange={(e) => setEmail(e.target.value)}
                className="af-input"
                placeholder="you@company.com"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="af-btn-primary min-h-[44px] w-full"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Sending link…</span>
                </>
              ) : (
                'Send reset instructions'
              )}
            </button>

            <p className="border-t border-af-rule-subtle pt-4 text-center text-xs text-af-muted">
              Remembered your password?{' '}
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
