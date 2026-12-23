import { useEffect, useState, type ReactNode } from 'react';

const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';

const RAW_BASE = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

export function withBase(routePath: string): string {
  const normalized = routePath.startsWith('/') ? routePath : `/${routePath}`;
  if (!RAW_BASE) return normalized;
  return normalized === '/' ? `${RAW_BASE}/` : `${RAW_BASE}${normalized}`;
}

function stripBase(pathname: string): string {
  if (!RAW_BASE) return pathname || '/';
  if (pathname === RAW_BASE || pathname === `${RAW_BASE}/`) return '/';
  if (pathname.startsWith(`${RAW_BASE}/`)) {
    return pathname.slice(RAW_BASE.length) || '/';
  }
  return pathname || '/';
}

export type RouteMatch =
  | { page: 'landing' }
  | { page: 'home' }
  | { page: 'news' }
  | { page: 'news-detail'; id: number }
  | { page: 'github' }
  | { page: 'github-detail'; id: number }
  | { page: 'about' }
  | { page: 'admin' };

function parseRoute(pathname: string): RouteMatch {
  const stripped = stripBase(pathname);
  const cleaned = stripped.replace(/\/+$/, '') || '/';
  if (cleaned === '/home') {
    return { page: 'home' };
  }
  if (cleaned === '/news') {
    return { page: 'news' };
  }
  const detailMatch = cleaned.match(/^\/news\/(\d+)$/);
  if (detailMatch?.[1]) {
    const id = Number.parseInt(detailMatch[1], 10);
    if (Number.isInteger(id) && id > 0) {
      return { page: 'news-detail', id };
    }
  }
  if (cleaned === '/github') {
    return { page: 'github' };
  }
  const githubDetailMatch = cleaned.match(/^\/github\/(\d+)$/);
  if (githubDetailMatch?.[1]) {
    const id = Number.parseInt(githubDetailMatch[1], 10);
    if (Number.isInteger(id) && id > 0) {
      return { page: 'github-detail', id };
    }
  }
  if (cleaned === '/about') {
    return { page: 'about' };
  }
  if (cleaned === '/admin') {
    return IS_STATIC_MODE ? { page: 'home' } : { page: 'admin' };
  }
  return { page: 'landing' };
}

export function navigate(to: string, state?: unknown) {
  const target = withBase(to);
  const current = window.location.pathname + window.location.search;
  if (current === target && state === undefined) return;
  window.history.pushState(state ?? null, '', target);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0 });
}

export function useRoute(): RouteMatch {
  const [route, setRoute] = useState<RouteMatch>(() =>
    parseRoute(window.location.pathname),
  );

  useEffect(() => {
    const handlePop = () => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  return route;
}

interface NavLinkProps {
  to: '/' | '/home' | '/news' | '/github' | '/about' | '/admin';
  active: boolean;
  children: ReactNode;
}

export function NavLink({ to, active, children }: NavLinkProps) {
  return (
    <a
      href={withBase(to)}
      onClick={(e) => {
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey
        ) {
          return;
        }
        e.preventDefault();
        navigate(to);
      }}
      className={
        active
          ? 'relative inline-flex h-11 items-center px-1 text-[14.5px] font-medium whitespace-nowrap text-ink transition-colors after:absolute after:bottom-1.5 after:left-1/2 after:h-[2px] after:w-6 after:-translate-x-1/2 after:rounded-full after:bg-accent sm:h-16 sm:text-[15.5px] sm:after:bottom-3.5'
          : 'relative inline-flex h-11 items-center px-1 text-[14.5px] font-normal whitespace-nowrap text-ink-muted transition-colors hover:text-ink sm:h-16 sm:text-[15.5px]'
      }
      aria-current={active ? 'page' : undefined}
    >
      {children}
    </a>
  );
}
