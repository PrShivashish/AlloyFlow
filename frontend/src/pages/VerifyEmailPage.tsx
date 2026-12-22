import { Check, Loader2, MailCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorSummary } from '../components/ErrorSummary';
import { CenteredPublicLayout } from '../components/PublicShell';
import { api, ApiError } from '../lib/api';
import { Link, useRouter } from '../lib/router';

export function VerifyEmailPage() {
  const { search } = useRouter();
  const attemptedRef = useRef(false);
  const tokenRef = useRef<string | null>(null);

  const [state, setState] = useState<'verifying' | 'success' | 'error' | 'missing'>('verifying');
  const [message, setMessage] = useState<string>('');
  const [requestId, setRequestId] = useState<string | null>(null);

  const runVerify = useCallback(async (token: string) => {
    setState('verifying');
    setRequestId(null);
    try {
      const res = await api.verifyEmail(token);
      setState('success');
      setMessage(
        res.message ||
          'Your work email has been verified. Sign in to complete your organization setup.'
      );
    } catch (err) {
      setState('error');
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        setMessage(
          err.isServiceUnavailable
            ? "We couldn't reach AlloyFlow. Check your connection and try again."
            : err.message
        );
      } else {
        setMessage('We could not verify this link. It may be invalid or expired.');
      }
    }
  }, []);

  useEffect(() => {
    if (attemptedRef.current) return;
    attemptedRef.current = true;

    const sp = new URLSearchParams(search);
    const rawToken = sp.get('token')?.trim() ?? '';

    if (!rawToken) {
      setState('missing');
      setMessage('The verification link is missing its token. Open the full link from your email.');
      return;
    }

    tokenRef.current = rawToken;
    // Strip token from browser history bar after reading it safely once
    window.history.replaceState({}, '', '/verify-email');
    void runVerify(rawToken);
  }, [search, runVerify]);

  return (
    <CenteredPublicLayout>
      <div className="af-panel p-6">
        <div className="flex items-center gap-2.5 text-af-primary-ink">
          {state === 'success' ? (
            <Check className="h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <MailCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          <h1 className="text-xl font-semibold tracking-tight text-af-ink">
            Email verification
          </h1>
        </div>

        {state === 'verifying' && (
          <div role="status" className="mt-4 flex items-center gap-2 text-sm text-af-muted">
            <Loader2 className="h-4 w-4 animate-spin text-af-primary" aria-hidden="true" />
            <span>Verifying your email address…</span>
          </div>
        )}

        {state === 'success' && (
          <div className="mt-4 space-y-5">
            <div role="status" className="af-note-primary text-sm text-af-ink">
              <p className="leading-relaxed">{message}</p>
            </div>
            <Link to="/login" className="af-btn-primary min-h-[44px] w-full">
              Sign in
            </Link>
          </div>
        )}

        {(state === 'error' || state === 'missing') && (
          <div className="mt-4 space-y-4">
            <ErrorSummary
              title={state === 'missing' ? 'Missing verification link' : 'Verification failed'}
              message={message}
              requestId={requestId}
              actions={
                state === 'error' && tokenRef.current ? (
                  <button
                    type="button"
                    onClick={() => void runVerify(tokenRef.current!)}
                    className="af-btn-danger min-h-[36px] px-3 py-1.5 text-xs"
                  >
                    Retry
                  </button>
                ) : undefined
              }
            />
            <Link to="/login" className="af-btn-secondary min-h-[44px] w-full">
              Back to sign in
            </Link>
          </div>
        )}
      </div>
    </CenteredPublicLayout>
  );
}
