import type { MetaResponse } from '@hub/shared';
import type { ReactNode } from 'react';
import { formatCompactSync } from '../lib/newsHelpers';
import { NavLink, navigate, withBase, type RouteMatch } from '../lib/router';
import { useTheme } from '../lib/theme';
import { SeasonBrandIcon } from './Icons';
import { SeasonMarginOrnaments } from './SeasonMarginOrnaments';
import { ThemeSwitcher } from './ThemeSwitcher';

interface LayoutProps {
  route: RouteMatch;
  meta: MetaResponse | null;
  adminAuthenticated?: boolean;
  children: ReactNode;
}

export function Layout({
  route,
  meta,
  adminAuthenticated = false,
  children,
}: LayoutProps) {
  const { season } = useTheme();
  const isNewsActive = route.page === 'news' || route.page === 'news-detail';
  const isGithubActive =
    route.page === 'github' || route.page === 'github-detail';

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-canvas text-ink">
      {/* Two organic oversized radial glows (top-right + bottom-left) — zero hard edges */}
      <div
        aria-hidden="true"
        className="season-organic-glow pointer-events-none fixed inset-0 z-0"
      />

      {/* Sparse asymmetric seasonal SVG accents (lg+ only) */}
      <SeasonMarginOrnaments season={season} />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-btn-primary-bg focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-btn-primary-ink"
      >
        跳到正文
      </a>

      {/* Borderless floating sticky header */}
      <header className="floating-header sticky top-0 z-30">
        <div className="mx-auto max-w-[1140px] px-5 sm:px-8 lg:px-10">
          <div className="flex flex-wrap items-center justify-between gap-x-4 sm:grid sm:h-16 sm:grid-cols-[1fr_auto_1fr] sm:flex-nowrap">
            {/* Left Brand + small seasonal badge */}
            <a
              href={withBase('/')}
              translate="no"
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
                navigate('/');
              }}
              className="inline-flex h-12 shrink-0 items-center gap-1.5 text-[16px] font-semibold tracking-tight text-ink transition-opacity hover:opacity-80 sm:h-16 sm:justify-self-start sm:text-[16.5px]"
            >
              <span>deservehy</span>
              <SeasonBrandIcon
                season={season}
                className="h-3.5 w-3.5 -translate-y-0.5"
              />
            </a>

            {/* Center short-underline nav (首页 / 新闻归档 / 开源雷达 / 关于 [+ 工作台]) */}
            <nav
              aria-label="主导航"
              className="order-3 flex w-full items-center justify-around gap-2 sm:order-2 sm:w-auto sm:justify-center sm:gap-8"
            >
              <NavLink to="/home" active={route.page === 'home'}>
                首页
              </NavLink>
              <NavLink to="/news" active={isNewsActive}>
                新闻归档
              </NavLink>
              <NavLink to="/github" active={isGithubActive}>
                开源雷达
              </NavLink>
              <NavLink to="/about" active={route.page === 'about'}>
                关于
              </NavLink>
              {adminAuthenticated && (
                <NavLink to="/admin" active={route.page === 'admin'}>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-accent"
                    />
                    <span>工作台</span>
                  </span>
                </NavLink>
              )}
            </nav>

            {/* Right Theme Switcher */}
            <div className="order-2 flex h-12 shrink-0 items-center sm:order-3 sm:h-16 sm:justify-self-end">
              <ThemeSwitcher />
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" className="relative z-10 flex-1">
        {children}
      </main>

      {/* Borderless floating footer with generous whitespace above */}
      <footer className="relative z-10 pt-14 pb-8">
        <div className="mx-auto flex max-w-[1140px] flex-col gap-1.5 px-5 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
          <span translate="no">© deservehy</span>
          {meta?.lastNewsSyncAt && (
            <span className="text-[11.5px] tabular-nums text-ink-muted">
              更新于 {formatCompactSync(meta.lastNewsSyncAt)}
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
