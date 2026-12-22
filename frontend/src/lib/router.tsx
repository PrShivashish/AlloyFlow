import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from 'react';

interface LocationState {
  pathname: string;
  search: string;
}

interface RouterContextValue {
  pathname: string;
  search: string;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function readWindowLocation(): LocationState {
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

export function RouterProvider({
  children,
  initialPath,
}: {
  children: ReactNode;
  initialPath?: string;
}) {
  const [loc, setLoc] = useState<LocationState>(() => {
    if (initialPath !== undefined) {
      const idx = initialPath.indexOf('?');
      if (idx === -1) return { pathname: initialPath, search: '' };
      return {
        pathname: initialPath.slice(0, idx) || '/',
        search: initialPath.slice(idx),
      };
    }
    return readWindowLocation();
  });

  useEffect(() => {
    const onPopState = () => {
      setLoc(readWindowLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const url = to.startsWith('/') ? to : `/${to}`;
    const idx = url.indexOf('?');
    const nextPathname = idx === -1 ? url : url.slice(0, idx) || '/';
    const nextSearch = idx === -1 ? '' : url.slice(idx);

    if (options?.replace) {
      window.history.replaceState({}, '', url);
    } else {
      window.history.pushState({}, '', url);
    }
    setLoc({ pathname: nextPathname, search: nextSearch });
  }, []);

  const value = useMemo(
    () => ({ pathname: loc.pathname, search: loc.search, navigate }),
    [loc.pathname, loc.search, navigate]
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) {
    throw new Error('useRouter must be used inside RouterProvider');
  }
  return ctx;
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  replace?: boolean;
}

export function Link({ to, replace, onClick, ...rest }: LinkProps) {
  const { navigate } = useRouter();
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.altKey ||
          e.ctrlKey ||
          e.shiftKey
        ) {
          return;
        }
        e.preventDefault();
        navigate(to, { replace });
      }}
      {...rest}
    />
  );
}
