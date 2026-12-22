import { Building2, ClipboardList, LogOut, Menu, Plus, Settings, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useRouter } from '../lib/router';
import { useSession } from '../lib/session';
import { RoleBadge } from './Badge';
import { DemoBanner } from './DemoBanner';

export function AlloyFlowLogo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5">
      <svg
        viewBox="0 0 32 30"
        className="h-6 w-6 shrink-0"
        aria-hidden="true"
      >
        <path
          fill={light ? '#F4F3E9' : '#132D2A'}
          d="M1 27 13 3h7L8 27zM14 27l4-8h10l4 8z"
        />
        <path fill={light ? '#FF985B' : '#91401E'} d="m19 16 4-8 4 8z" />
      </svg>
      <span
        className={`text-[1.0625rem] font-semibold tracking-tight ${
          light ? 'text-af-inverse-ink' : 'text-af-ink'
        }`}
      >
        AlloyFlow
      </span>
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, isDemo, logout } = useSession();
  const { pathname, navigate } = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    drawerCloseRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  if (!user) return null;

  const isQueue =
    pathname === '/' ||
    pathname === '/app' ||
    pathname === '/app/orders' ||
    (pathname.startsWith('/app/orders/') && pathname !== '/app/orders/new') ||
    (pathname.startsWith('/orders/') && pathname !== '/orders/new');
  const isNewOrder = pathname === '/app/orders/new' || pathname === '/orders/new';
  const isSettings = pathname === '/app/settings';

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-af-paper text-af-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-control focus:bg-af-inverse focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-af-inverse-ink"
      >
        Skip to main content
      </a>

      {/* Compact dark spruce application header */}
      <header className="af-inverse-bar sticky top-0 z-20 border-b border-af-inverse-border bg-af-inverse text-af-inverse-ink">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-4 lg:gap-6">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-af-inverse-ink hover:bg-af-inverse-plate lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <Link to="/app/orders" className="rounded-control py-1">
              <AlloyFlowLogo light />
            </Link>

            <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
              <Link
                to="/app/orders"
                aria-current={isQueue ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-control px-3 py-1.5 text-sm font-medium transition-colors ${
                  isQueue
                    ? 'bg-af-inverse-plate text-af-inverse-ink ring-1 ring-inset ring-af-inverse-rule'
                    : 'text-af-inverse-muted hover:bg-af-inverse-plate/70 hover:text-af-inverse-ink'
                }`}
              >
                <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
                Work queue
              </Link>

              {user.role === 'BUYER' && (
                <Link
                  to="/app/orders/new"
                  aria-current={isNewOrder ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-control px-3 py-1.5 text-sm font-medium transition-colors ${
                    isNewOrder
                      ? 'bg-af-inverse-plate text-af-inverse-ink ring-1 ring-inset ring-af-inverse-rule'
                      : 'text-af-inverse-muted hover:bg-af-inverse-plate/70 hover:text-af-inverse-ink'
                  }`}
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Issue PO
                </Link>
              )}

              <Link
                to="/app/settings"
                aria-current={isSettings ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-control px-3 py-1.5 text-sm font-medium transition-colors ${
                  isSettings
                    ? 'bg-af-inverse-plate text-af-inverse-ink ring-1 ring-inset ring-af-inverse-rule'
                    : 'text-af-inverse-muted hover:bg-af-inverse-plate/70 hover:text-af-inverse-ink'
                }`}
              >
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                Account settings
              </Link>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden items-center gap-2 border-r border-af-inverse-border pr-3 text-xs text-af-inverse-muted xl:flex">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-af-copper-bright" aria-hidden="true" />
              <span className="max-w-[180px] truncate font-medium text-af-inverse-ink">
                {user.plant.name}
              </span>
              <span className="font-mono text-af-inverse-muted">{user.plant.code}</span>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden max-w-[160px] truncate text-xs text-af-inverse-muted sm:inline">
                {user.display_name}
              </span>
              <RoleBadge role={user.role} onDark />
            </div>

            {/* Single exit control per layout: DemoBanner owns Exit demo when isDemo is true */}
            {!isDemo && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="hidden items-center gap-1.5 rounded-control border border-af-inverse-rule bg-af-inverse-plate px-2.5 py-1.5 text-xs font-medium text-af-inverse-ink transition-colors hover:border-af-inverse-muted disabled:opacity-60 lg:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Distinct isolated demo strip (hidden for real employee sessions) */}
      {isDemo && <DemoBanner />}

      {/* Mobile navigation drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-af-inverse/65"
            aria-hidden="true"
            onClick={() => {
              setDrawerOpen(false);
              menuButtonRef.current?.focus();
            }}
          />
          <div className="af-drawer-panel af-on-dark relative z-50 flex w-72 max-w-[85vw] shrink-0 flex-col bg-af-inverse text-af-inverse-ink">
            <div className="flex h-14 items-center justify-between border-b border-af-inverse-border px-4">
              <Link to="/app/orders" className="rounded-control py-1">
                <AlloyFlowLogo light />
              </Link>
              <button
                ref={drawerCloseRef}
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  menuButtonRef.current?.focus();
                }}
                aria-label="Close navigation menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-control text-af-inverse-muted hover:bg-af-inverse-plate hover:text-af-inverse-ink"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="border-b border-af-inverse-border px-4 py-3.5 text-xs">
              <div className="flex items-start gap-2">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-af-copper-bright" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="truncate font-semibold text-af-inverse-ink">
                    {user.plant.name}
                  </div>
                  <div className="truncate text-af-inverse-muted">
                    {user.plant.organization_name}
                  </div>
                  <div className="mt-1 font-mono text-af-inverse-muted">
                    {user.plant.code} · {user.plant.timezone}
                  </div>
                </div>
              </div>
            </div>

            <nav aria-label="Mobile navigation" className="flex-1 space-y-1 p-3">
              <Link
                to="/app/orders"
                aria-current={isQueue ? 'page' : undefined}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium transition-colors ${
                  isQueue
                    ? 'bg-af-inverse-plate text-af-inverse-ink ring-1 ring-inset ring-af-inverse-rule'
                    : 'text-af-inverse-muted hover:bg-af-inverse-plate/70 hover:text-af-inverse-ink'
                }`}
              >
                <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
                Work queue
              </Link>

              {user.role === 'BUYER' && (
                <Link
                  to="/app/orders/new"
                  aria-current={isNewOrder ? 'page' : undefined}
                  className={`flex min-h-[44px] items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium transition-colors ${
                    isNewOrder
                      ? 'bg-af-inverse-plate text-af-inverse-ink ring-1 ring-inset ring-af-inverse-rule'
                      : 'text-af-inverse-muted hover:bg-af-inverse-plate/70 hover:text-af-inverse-ink'
                  }`}
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Issue PO
                </Link>
              )}

              <Link
                to="/app/settings"
                aria-current={isSettings ? 'page' : undefined}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium transition-colors ${
                  isSettings
                    ? 'bg-af-inverse-plate text-af-inverse-ink ring-1 ring-inset ring-af-inverse-rule'
                    : 'text-af-inverse-muted hover:bg-af-inverse-plate/70 hover:text-af-inverse-ink'
                }`}
              >
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                Account settings
              </Link>
            </nav>

            <div className="border-t border-af-inverse-border p-4">
              <div className="truncate text-sm font-medium text-af-inverse-ink">
                {user.display_name}
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <RoleBadge role={user.role} onDark />
                <span className="truncate font-mono text-xs text-af-inverse-muted">
                  {user.plant.code}
                </span>
              </div>
              {!isDemo && (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-control border border-af-inverse-rule bg-af-inverse-plate px-3 py-2 text-sm font-medium text-af-inverse-ink hover:border-af-inverse-muted disabled:opacity-60"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-5 outline-none sm:px-6 lg:px-8 lg:py-7"
      >
        {children}
      </main>
    </div>
  );
}
