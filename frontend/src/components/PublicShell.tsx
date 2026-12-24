import type { ReactNode } from 'react';
import { Link } from '../lib/router';
import { useSession } from '../lib/session';
import { AlloyFlowLogo } from './AppShell';

export function PublicHeader({
  showDemoBadge = false,
}: {
  showDemoBadge?: boolean;
}) {
  const { features } = useSession();
  const registrationDisabled = import.meta.env.VITE_PUBLIC_DEMO === 'true' || features?.registration_enabled === false;

  return (
    <header className="af-inverse-bar border-b border-af-inverse-border bg-af-inverse text-af-inverse-ink">
      <div className="mx-auto flex h-16 max-w-[1176px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/" className="rounded-control py-1">
            <AlloyFlowLogo light />
          </Link>
          {showDemoBadge && (
            <span className="hidden font-mono text-xs text-af-inverse-muted sm:inline">
              Isolated sample data
            </span>
          )}
        </div>

        <nav aria-label="Public navigation" className="flex shrink-0 items-center gap-2 sm:gap-3">
          {import.meta.env.VITE_PUBLIC_DEMO !== 'true' && (<Link
            to="/login"
            className="inline-flex min-h-[38px] items-center rounded-control px-3 py-1.5 text-sm font-medium text-af-inverse-ink transition-colors hover:bg-af-inverse-plate"
          >
            Sign in
          </Link>)}
          {!registrationDisabled && (
            <Link
              to="/signup"
              className="inline-flex min-h-[38px] items-center rounded-control border border-af-inverse-rule bg-af-inverse-plate px-3 py-1.5 text-sm font-medium text-af-inverse-ink transition-colors hover:border-af-inverse-muted"
            >
              Create account
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}

export function CenteredPublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-af-paper text-af-ink">
      <PublicHeader />
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-md">{children}</div>
      </main>
      <footer className="border-t border-af-line bg-af-paper py-5">
        <div className="mx-auto max-w-[1176px] px-4 text-center text-xs text-af-faint sm:px-6">
          AlloyFlow — Purchase order, weighbridge receipt, and quality reconciliation
        </div>
      </footer>
    </div>
  );
}
