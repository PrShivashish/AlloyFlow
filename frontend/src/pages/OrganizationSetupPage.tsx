import { Loader2, LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ErrorSummary } from '../components/ErrorSummary';
import { CenteredPublicLayout } from '../components/PublicShell';
import { api, ApiError } from '../lib/api';
import { useRouter } from '../lib/router';
import { useSession } from '../lib/session';

export function OrganizationSetupPage() {
  const { user, refreshSession, logout } = useSession();
  const { navigate } = useRouter();

  const [organizationName, setOrganizationName] = useState('');
  const [plantCode, setPlantCode] = useState('');
  const [plantName, setPlantName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');

  const [createdWorkspace, setCreatedWorkspace] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const emailVerified = Boolean(
    (user as { email_verified?: boolean } | null)?.email_verified
  );

  const handleRetryRefresh = async () => {
    setRefreshing(true);
    setErrorMessage(null);
    try {
      await refreshSession();
      navigate('/app/orders', { replace: true });
    } catch {
      setErrorMessage(
        'Your organization was created, but we could not refresh your session yet. Try refreshing again.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || createdWorkspace) return;
    if (organizationName.trim().length < 2 || plantName.trim().length < 2 || !plantCode.trim()) {
      setErrorMessage('Enter an organization name, plant code, and plant name.');
      setRequestId(null);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setRequestId(null);
    let workspaceCreated = false;
    try {
      await api.createWorkspace({
        organization_name: organizationName.trim(),
        plant_code: plantCode.trim().toUpperCase(),
        plant_name: plantName.trim(),
        timezone: timezone.trim() || 'Asia/Kolkata',
      });
      workspaceCreated = true;
      setCreatedWorkspace(true);
      await refreshSession();
      navigate('/app/orders', { replace: true });
    } catch (err) {
      if (workspaceCreated) {
        setErrorMessage(
          'Your organization was created, but refreshing your session failed. Click "Refresh session" below instead of submitting again.'
        );
      } else if (err instanceof ApiError) {
        setRequestId(err.requestId);
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not create your organization workspace. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenteredPublicLayout>
      <div className="af-panel p-6">
        <p className="text-sm font-medium text-af-copper">First plant setup</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-af-ink">
          Organization setup
        </h1>
        <p className="mt-1 text-sm text-af-muted">
          Create your isolated organization and first plant workspace to start tracking purchase
          orders.
        </p>

        {!emailVerified && (
          <div className="mt-4">
            <ErrorSummary
              tone="warning"
              title="Email verification required"
              message="Open the verification link sent to your email address before creating your organization."
              autoFocus={false}
            />
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          {errorMessage && (
            <ErrorSummary
              title={
                createdWorkspace
                  ? 'Session refresh needed'
                  : 'Could not create organization'
              }
              message={errorMessage}
              requestId={requestId}
            />
          )}
          <div>
            <label htmlFor="setup-org" className="af-label">
              Organization name *
            </label>
            <input
              id="setup-org"
              type="text"
              value={organizationName}
              disabled={submitting || !emailVerified || createdWorkspace}
              onChange={(e) => setOrganizationName(e.target.value)}
              className="af-input"
              placeholder="Deccan Alloys Pvt Ltd"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="setup-code" className="af-label">
                Plant code *
              </label>
              <input
                id="setup-code"
                type="text"
                value={plantCode}
                disabled={submitting || !emailVerified || createdWorkspace}
                onChange={(e) => setPlantCode(e.target.value)}
                className="af-input font-mono"
                placeholder="PLT-01"
              />
            </div>
            <div>
              <label htmlFor="setup-tz" className="af-label">
                Timezone
              </label>
              <input
                id="setup-tz"
                type="text"
                value={timezone}
                disabled={submitting || !emailVerified || createdWorkspace}
                onChange={(e) => setTimezone(e.target.value)}
                className="af-input"
                placeholder="Asia/Kolkata"
              />
            </div>
          </div>
          <div>
            <label htmlFor="setup-plant" className="af-label">
              Plant name *
            </label>
            <input
              id="setup-plant"
              type="text"
              value={plantName}
              disabled={submitting || !emailVerified || createdWorkspace}
              onChange={(e) => setPlantName(e.target.value)}
              className="af-input"
              placeholder="Pune Foundry Unit 1"
            />
          </div>
          {createdWorkspace ? (
            <button
              type="button"
              onClick={() => void handleRetryRefresh()}
              disabled={refreshing}
              className="af-btn-primary min-h-[44px] w-full"
            >
              {refreshing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Refreshing session…</span>
                </>
              ) : (
                'Refresh session'
              )}
            </button>
          ) : (
            <button
              type="submit"
              disabled={submitting || !emailVerified}
              className="af-btn-primary min-h-[44px] w-full"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Setting up workspace…</span>
                </>
              ) : (
                'Create organization & continue'
              )}
            </button>
          )}
        </form>

        <div className="mt-5 border-t border-af-rule-subtle pt-4 text-center">
          <button
            type="button"
            onClick={() =>
              void logout()
                .catch(() => undefined)
                .finally(() => navigate('/login', { replace: true }))
            }
            className="af-btn-ghost text-xs"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </CenteredPublicLayout>
  );
}
