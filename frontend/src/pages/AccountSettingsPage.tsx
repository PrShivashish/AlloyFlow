import { Check, Eye, EyeOff, KeyRound, Loader2, LogOut, User } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { RoleBadge } from '../components/Badge';
import { ErrorSummary } from '../components/ErrorSummary';
import { api, ApiError } from '../lib/api';
import { useRouter } from '../lib/router';
import { useSession } from '../lib/session';

export function AccountSettingsPage() {
  const { user, isDemo, logout, endDemo } = useSession();
  const { navigate } = useRouter();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordRequestId, setPasswordRequestId] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  if (!user) return null;

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingPassword || isDemo) return;

    setPasswordError(null);
    setPasswordSuccess(null);
    setPasswordRequestId(null);

    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 12) {
      setPasswordError('Use at least 12 characters for your new password.');
      return;
    }
    if (confirmPassword !== newPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setSubmittingPassword(true);
    try {
      const res = await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        password_confirm: confirmPassword,
      });
      setPasswordSuccess(res.message || 'Your password has been updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        setPasswordRequestId(err.requestId);
        if (err.isServiceUnavailable) {
          setPasswordError("We couldn't reach AlloyFlow. Check your connection and try again.");
        } else {
          setPasswordError(err.message);
        }
      } else {
        setPasswordError('Could not update password. Please try again.');
      }
    } finally {
      setSubmittingPassword(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      if (isDemo) {
        await endDemo();
        navigate('/', { replace: true });
      } else {
        await logout();
        navigate('/login', { replace: true });
      }
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-af-ink sm:text-2xl">
          Account settings
        </h1>
        <p className="mt-1 text-sm text-af-muted">
          Review your profile, plant assignment, and sign-in settings.
        </p>
      </div>

      {/* Single flat panel with hairline section dividers (no nested cards) */}
      <div className="af-panel divide-y divide-af-line">
        {/* Account details */}
        <section aria-labelledby="account-profile-heading" className="p-6">
          <div className="flex items-center gap-2 border-b border-af-rule-subtle pb-3">
            <User className="h-4 w-4 text-af-primary-ink" aria-hidden="true" />
            <h2 id="account-profile-heading" className="text-base font-semibold text-af-ink">
              Profile &amp; plant assignment
            </h2>
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-af-faint">Display name</dt>
              <dd className="mt-0.5 font-medium text-af-ink">{user.display_name}</dd>
            </div>
            <div>
              <dt className="text-xs text-af-faint">Assigned role</dt>
              <dd className="mt-1">
                <RoleBadge role={user.role} />
              </dd>
            </div>
            <div className="border-t border-af-rule-subtle pt-4 sm:col-span-2">
              <dt className="text-xs text-af-faint">Plant &amp; organization</dt>
              <dd className="mt-1 text-sm text-af-ink">
                <span className="font-medium">{user.plant.name}</span>{' '}
                <span className="font-mono text-xs text-af-muted">({user.plant.code})</span>
                <div className="mt-0.5 text-xs text-af-muted">
                  {user.plant.organization_name} · Timezone {user.plant.timezone}
                </div>
              </dd>
            </div>
            <div className="border-t border-af-rule-subtle pt-4">
              <dt className="text-xs text-af-faint">Username</dt>
              <dd className="mt-0.5 font-mono text-xs text-af-muted">{user.username}</dd>
            </div>
            {user.email && (
              <div className="border-t border-af-rule-subtle pt-4">
                <dt className="text-xs text-af-faint">Work email</dt>
                <dd className="mt-0.5 break-all text-xs text-af-muted">{user.email}</dd>
              </div>
            )}
          </dl>
        </section>

        {/* Password section */}
        <section aria-labelledby="account-password-heading" className="p-6">
          <div className="flex items-center gap-2 border-b border-af-rule-subtle pb-3">
            <KeyRound className="h-4 w-4 text-af-primary-ink" aria-hidden="true" />
            <h2 id="account-password-heading" className="text-base font-semibold text-af-ink">
              Password
            </h2>
          </div>

          {isDemo ? (
            <div className="mt-4 rounded-control border border-af-line bg-af-paper px-4 py-3 text-sm text-af-muted">
              <p className="font-medium text-af-ink">Password management is unavailable in private demos</p>
              <p className="mt-1 text-xs leading-relaxed">
                This temporary demo session uses synthetic personas. Sign in with an employee
                account to manage passwords.
              </p>
            </div>
          ) : (
            <form onSubmit={handlePasswordChange} noValidate className="mt-4 max-w-md space-y-4">
              {passwordSuccess && (
                <div role="status" className="af-note-primary flex items-center gap-2 text-sm">
                  <Check className="h-4 w-4 shrink-0 text-af-primary" aria-hidden="true" />
                  <span className="text-af-ink">{passwordSuccess}</span>
                </div>
              )}

              {passwordError && (
                <ErrorSummary
                  title="Could not update password"
                  message={passwordError}
                  requestId={passwordRequestId}
                />
              )}

              <div>
                <label htmlFor="settings-current-pw" className="af-label">
                  Current password
                </label>
                <div className="relative">
                  <input
                    id="settings-current-pw"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPassword}
                    disabled={submittingPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="af-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((prev) => !prev)}
                    aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                    aria-pressed={showPasswords}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-af-muted transition-colors hover:text-af-ink"
                  >
                    {showPasswords ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="settings-new-pw" className="af-label">
                  New password
                </label>
                <input
                  id="settings-new-pw"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  disabled={submittingPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="af-input"
                  placeholder="At least 12 characters"
                />
              </div>

              <div>
                <label htmlFor="settings-confirm-pw" className="af-label">
                  Confirm new password
                </label>
                <input
                  id="settings-confirm-pw"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  disabled={submittingPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="af-input"
                />
              </div>

              <button
                type="submit"
                disabled={submittingPassword}
                className="af-btn-primary"
              >
                {submittingPassword ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Updating…</span>
                  </>
                ) : (
                  'Update password'
                )}
              </button>
            </form>
          )}
        </section>

        {/* Sign out — hidden in demo mode because DemoBanner owns the single Exit demo control */}
        {!isDemo && (
          <section className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-base font-semibold text-af-ink">Sign out</h2>
              <p className="mt-0.5 text-sm text-af-muted">
                Sign out of your account on this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
              className="af-btn-secondary"
            >
              {signingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
