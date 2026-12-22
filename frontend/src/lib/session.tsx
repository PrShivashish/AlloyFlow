import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, resetCsrfContext, setAuthRequiredHandler } from './api';
import type {
  DemoContextInfo,
  FeatureFlags,
  SessionResponse,
  SessionUser,
  UserRole,
} from './types';

interface SessionContextValue {
  user: SessionUser | null;
  isDemo: boolean;
  demo: DemoContextInfo | null;
  features: FeatureFlags | null;
  loading: boolean;
  serviceUnavailable: boolean;
  serviceUnavailableMessage: string | null;
  sessionExpiredNotice: boolean;
  logoutWarning: string | null;
  demoEpoch: number;
  clearExpiredNotice: () => void;
  clearLogoutWarning: () => void;
  refreshSession: () => Promise<void>;
  login: (username: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<boolean>;
  startDemo: () => Promise<SessionUser>;
  switchPersona: (persona: UserRole) => Promise<SessionUser>;
  resetDemo: () => Promise<SessionUser>;
  endDemo: () => Promise<boolean>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

const OUTAGE_MESSAGE = "We couldn't reach AlloyFlow. Check your connection and try again.";

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [demo, setDemo] = useState<DemoContextInfo | null>(null);
  const [features, setFeatures] = useState<FeatureFlags | null>(null);
  const [loading, setLoading] = useState(true);
  const [serviceUnavailable, setServiceUnavailable] = useState(false);
  const [serviceUnavailableMessage, setServiceUnavailableMessage] = useState<string | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [logoutWarning, setLogoutWarning] = useState<string | null>(null);
  const [demoEpoch, setDemoEpoch] = useState(0);
  const sessionTransitionRef = useRef(false);

  const clearClientState = useCallback(() => {
    setUser(null);
    setIsDemo(false);
    setDemo(null);
    queryClient.clear();
  }, [queryClient]);

  const applyAuthenticatedSession = useCallback(
    (res: SessionResponse, options?: { clearCache?: boolean; bumpDemoEpoch?: boolean }): SessionUser => {
      if (!res.authenticated || !res.user) {
        throw new Error('Authentication did not return an active user session.');
      }
      if (options?.clearCache !== false) {
        queryClient.clear();
      }
      setServiceUnavailable(false);
      setServiceUnavailableMessage(null);
      setSessionExpiredNotice(false);
      setLogoutWarning(null);
      if (res.features !== undefined) {
        setFeatures(res.features);
      }
      setUser(res.user);
      setIsDemo(Boolean(res.is_demo));
      setDemo(res.demo ?? null);
      if (options?.bumpDemoEpoch) {
        setDemoEpoch((prev) => prev + 1);
      }
      return res.user;
    },
    [queryClient]
  );

  useEffect(() => {
    setAuthRequiredHandler(() => {
      // Ignore stale 401 responses from requests started right before a persona switch or reset.
      if (sessionTransitionRef.current) return;
      clearClientState();
      setSessionExpiredNotice(true);
    });
    return () => setAuthRequiredHandler(null);
  }, [clearClientState]);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getSession();
      if (res.features !== undefined) {
        setFeatures(res.features);
      }
      setServiceUnavailable(false);
      setServiceUnavailableMessage(null);
      if (res.authenticated && res.user) {
        setUser(res.user);
        setIsDemo(Boolean(res.is_demo));
        setDemo(res.demo ?? null);
      } else {
        clearClientState();
      }
    } catch (err) {
      clearClientState();
      if (
        (err instanceof ApiError && (err.isServiceUnavailable || err.status >= 500)) ||
        !(err instanceof ApiError)
      ) {
        setServiceUnavailable(true);
        setServiceUnavailableMessage(OUTAGE_MESSAGE);
      } else {
        setServiceUnavailable(false);
        setServiceUnavailableMessage(null);
      }
    } finally {
      setLoading(false);
    }
  }, [clearClientState]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (username: string, password: string): Promise<SessionUser> => {
      const res = await api.login(username, password);
      return applyAuthenticatedSession(res, { clearCache: true });
    },
    [applyAuthenticatedSession]
  );

  const logout = useCallback(async (): Promise<boolean> => {
    let confirmed = true;
    try {
      await api.logout();
      setLogoutWarning(null);
    } catch {
      confirmed = false;
      setLogoutWarning(
        'Your local workspace was cleared, but server sign-out could not be confirmed. Close this tab if you are on a shared device.'
      );
    } finally {
      clearClientState();
      resetCsrfContext();
      setSessionExpiredNotice(false);
      // Re-fetch fresh CSRF metadata for next sign-in cleanly
      void api.getSession().catch(() => {});
    }
    return confirmed;
  }, [clearClientState]);

  const startDemo = useCallback(async (): Promise<SessionUser> => {
    const res = await api.startDemo();
    return applyAuthenticatedSession(res, { clearCache: true, bumpDemoEpoch: true });
  }, [applyAuthenticatedSession]);

  const switchPersona = useCallback(
    async (persona: UserRole): Promise<SessionUser> => {
      sessionTransitionRef.current = true;
      try {
        await queryClient.cancelQueries();
        const res = await api.switchDemoPersona(persona);
        const nextUser = applyAuthenticatedSession(res, { clearCache: true, bumpDemoEpoch: true });
        await queryClient.refetchQueries();
        return nextUser;
      } finally {
        sessionTransitionRef.current = false;
      }
    },
    [applyAuthenticatedSession, queryClient]
  );

  const resetDemo = useCallback(async (): Promise<SessionUser> => {
    sessionTransitionRef.current = true;
    try {
      await queryClient.cancelQueries();
      const res = await api.resetDemo();
      const nextUser = applyAuthenticatedSession(res, { clearCache: true, bumpDemoEpoch: true });
      await queryClient.refetchQueries();
      return nextUser;
    } finally {
      sessionTransitionRef.current = false;
    }
  }, [applyAuthenticatedSession, queryClient]);

  const endDemo = useCallback(async (): Promise<boolean> => {
    let confirmed = true;
    try {
      await api.endDemo();
      setLogoutWarning(null);
    } catch {
      confirmed = false;
      setLogoutWarning(
        'Your demo session was cleared on this screen, but we could not confirm ending it on the server.'
      );
    } finally {
      clearClientState();
      setSessionExpiredNotice(false);
      void api.getSession().catch(() => {});
    }
    return confirmed;
  }, [clearClientState]);

  const clearExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(false);
  }, []);

  const clearLogoutWarning = useCallback(() => {
    setLogoutWarning(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isDemo,
      demo,
      features,
      loading,
      serviceUnavailable,
      serviceUnavailableMessage,
      sessionExpiredNotice,
      logoutWarning,
      demoEpoch,
      clearExpiredNotice,
      clearLogoutWarning,
      refreshSession,
      login,
      logout,
      startDemo,
      switchPersona,
      resetDemo,
      endDemo,
    }),
    [
      user,
      isDemo,
      demo,
      features,
      loading,
      serviceUnavailable,
      serviceUnavailableMessage,
      sessionExpiredNotice,
      logoutWarning,
      demoEpoch,
      clearExpiredNotice,
      clearLogoutWarning,
      refreshSession,
      login,
      logout,
      startDemo,
      switchPersona,
      resetDemo,
      endDemo,
    ]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return ctx;
}
