import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Component, useEffect, type ReactNode } from 'react';
import { AppShell } from './components/AppShell';
import { CenteredPublicLayout } from './components/PublicShell';
import { ServiceUnavailableBanner } from './components/ServiceUnavailableBanner';
import { RouterProvider, useRouter } from './lib/router';
import { SessionProvider, useSession } from './lib/session';
import { AccountSettingsPage } from './pages/AccountSettingsPage';
import { DemoEntryPage } from './pages/DemoEntryPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { InviteAcceptPage } from './pages/InviteAcceptPage';
import { LoginPage } from './pages/LoginPage';
import { NewOrderPage } from './pages/NewOrderPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { OrganizationSetupPage } from './pages/OrganizationSetupPage';
import { PublicLandingPage } from './pages/PublicLandingPage';
import { QueuePage } from './pages/QueuePage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SignupPage } from './pages/SignupPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-af-paper p-6 text-af-ink">
          <div className="af-panel max-w-md p-6 text-center">
            <h1 className="text-lg font-semibold text-af-ink">
              Something went wrong displaying this view
            </h1>
            <p className="mt-2 text-sm text-af-muted">
              Reload the page or return to the work queue. Your saved server records are
              unaffected.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => window.location.assign('/app/orders')}
                className="af-btn-primary"
              >
                Back to queue
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="af-btn-secondary"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
        staleTime: 10_000,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

const defaultQueryClient = createQueryClient();

const GUEST_ONLY_PATHS = new Set(['/', '/login', '/signup', '/demo', '/forgot-password']);

function resolveLegacyRedirect(pathname: string, search: string): string | null {
  if (pathname === '/orders/new') {
    return `/app/orders/new${search}`;
  }
  const legacyOrderMatch = /^\/orders\/([^/]+)$/.exec(pathname);
  if (legacyOrderMatch) {
    return `/app/orders/${legacyOrderMatch[1]}${search}`;
  }
  return null;
}

function AppRoutes() {
  const { user, loading, serviceUnavailable, demoEpoch } = useSession();
  const { pathname, search, navigate } = useRouter();

  const legacyRedirect = resolveLegacyRedirect(pathname, search);
  const isAppRoute = pathname === '/app' || pathname.startsWith('/app/');

  useEffect(() => {
    if (legacyRedirect) {
      navigate(legacyRedirect, { replace: true });
      return;
    }
    if (loading) return;

    if (user && GUEST_ONLY_PATHS.has(pathname)) {
      navigate('/app/orders', { replace: true });
      return;
    }

    if (!user && !serviceUnavailable && isAppRoute) {
      navigate(import.meta.env.VITE_PUBLIC_DEMO === 'true' ? '/' : '/login', { replace: true });
    }
  }, [legacyRedirect, loading, user, serviceUnavailable, pathname, isAppRoute, navigate]);

  if (legacyRedirect) {
    return null;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-af-paper p-6">
        <div className="flex items-center gap-3 text-sm font-medium text-af-muted">
          <div
            className="h-4 w-4 animate-spin rounded-full border-2 border-af-line border-t-af-primary"
            aria-hidden="true"
          />
          Loading AlloyFlow…
        </div>
      </div>
    );
  }

  if (import.meta.env.VITE_PUBLIC_DEMO === 'true' && !isAppRoute && pathname !== '/' && pathname !== '/demo') return <PublicLandingPage />;

  if (pathname === '/verify-email') {
    return (
      <>
        <ServiceUnavailableBanner />
        <VerifyEmailPage />
      </>
    );
  }
  if (pathname === '/reset-password') {
    return (
      <>
        <ServiceUnavailableBanner />
        <ResetPasswordPage />
      </>
    );
  }
  if (pathname === '/invite') {
    return (
      <>
        <ServiceUnavailableBanner />
        <InviteAcceptPage />
      </>
    );
  }

  if (pathname === '/') {
    if (user) return null;
    return (
      <>
        <ServiceUnavailableBanner />
        <PublicLandingPage />
      </>
    );
  }
  if (pathname === '/demo') {
    if (user) return null;
    return (
      <>
        <ServiceUnavailableBanner />
        <DemoEntryPage />
      </>
    );
  }
  if (pathname === '/login') {
    if (user) return null;
    return (
      <>
        <ServiceUnavailableBanner />
        <LoginPage />
      </>
    );
  }
  if (pathname === '/signup') {
    if (user) return null;
    return (
      <>
        <ServiceUnavailableBanner />
        <SignupPage />
      </>
    );
  }
  if (pathname === '/forgot-password') {
    if (user) return null;
    return (
      <>
        <ServiceUnavailableBanner />
        <ForgotPasswordPage />
      </>
    );
  }

  if (!user && isAppRoute && serviceUnavailable) {
    return (
      <div className="min-h-screen bg-af-paper text-af-ink">
        <ServiceUnavailableBanner />
        <CenteredPublicLayout>
          <div className="af-panel p-6 text-center">
            <h1 className="text-lg font-semibold text-af-ink">Unable to load your workspace</h1>
            <p className="mt-2 text-sm text-af-muted">
              We couldn&apos;t verify your session because AlloyFlow is temporarily unreachable. Use
              the Retry button above once your connection is restored.
            </p>
          </div>
        </CenteredPublicLayout>
      </div>
    );
  }

  if (!user && isAppRoute) {
    return null;
  }

  if (user && isAppRoute && !(user as { plant: unknown }).plant) {
    return (
      <>
        <ServiceUnavailableBanner />
        <OrganizationSetupPage />
      </>
    );
  }

  if (user && isAppRoute) {
    let page: ReactNode;
    if (pathname === '/app' || pathname === '/app/orders') {
      page = <QueuePage />;
    } else if (pathname === '/app/orders/new') {
      page = <NewOrderPage />;
    } else if (pathname === '/app/settings') {
      page = <AccountSettingsPage />;
    } else {
      const orderMatch = /^\/app\/orders\/([^/]+)$/.exec(pathname);
      if (orderMatch) {
        page = <OrderDetailPage orderId={decodeURIComponent(orderMatch[1])} />;
      } else {
        page = <NotFoundPage />;
      }
    }

    return (
      <>
        <ServiceUnavailableBanner />
        <AppShell>
          {/* Key by user.id and demoEpoch so switching persona or resetting clears stale modal/draft state */}
          <div key={`${user.id}-${demoEpoch}`}>{page}</div>
        </AppShell>
      </>
    );
  }

  return (
    <>
      <ServiceUnavailableBanner />
      <CenteredPublicLayout>
        <NotFoundPage />
      </CenteredPublicLayout>
    </>
  );
}

export function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={defaultQueryClient}>
        <RouterProvider>
          <SessionProvider>
            <AppRoutes />
          </SessionProvider>
        </RouterProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

export default App;
