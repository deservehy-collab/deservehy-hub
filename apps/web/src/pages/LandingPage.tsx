import { useState } from 'react';
import { AdminLoginModal } from '../components/AdminLoginModal';
import {
  ArrowRightIcon,
  LockIcon,
  LogOutIcon,
  SeasonBrandIcon,
  ShieldCheckIcon,
} from '../components/Icons';
import { SeasonMarginOrnaments } from '../components/SeasonMarginOrnaments';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { IS_STATIC_MODE } from '../lib/api';
import { navigate } from '../lib/router';
import { SEASON_META, useTheme } from '../lib/theme';

interface LandingPageProps {
  adminAuthenticated: boolean;
  adminConfigured: boolean;
  onAdminLoginSuccess: () => void;
  onAdminLogout: () => Promise<void>;
}

export function LandingPage({
  adminAuthenticated,
  adminConfigured,
  onAdminLoginSuccess,
  onAdminLogout,
}: LandingPageProps) {
  const { season } = useTheme();
  const seasonInfo = SEASON_META[season];
  const [loginOpen, setLoginOpen] = useState(false);

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-canvas text-ink">
      {/* Seamless organic radial glows */}
      <div
        aria-hidden="true"
        className="season-organic-glow pointer-events-none fixed inset-0 z-0"
      />

      {/* Sparse asymmetric seasonal SVG accents (lg+ only) */}
      <SeasonMarginOrnaments season={season} />

      {/* Prominent viewport-edge botanical artwork sweeping from top-right */}
      <img
        src={seasonInfo.image}
        alt=""
        width={760}
        height={520}
        className="hero-season-art pointer-events-none fixed top-0 right-0 z-0 max-h-[34vh] w-[300px] select-none object-contain object-right-top opacity-88 sm:-top-3 sm:-right-4 sm:max-h-[48vh] sm:w-[480px] sm:opacity-92 lg:-top-5 lg:-right-8 lg:max-h-[58vh] lg:w-[580px] lg:opacity-95 xl:-top-6 xl:-right-8 xl:max-h-[64vh] xl:w-[660px] 2xl:max-h-[70vh] 2xl:w-[760px]"
      />

      <a
        href="#landing-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-btn-primary-bg focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-btn-primary-ink"
      >
        跳到正文
      </a>

      {/* Minimal floating top row */}
      <header className="relative z-20 mx-auto flex h-16 w-full max-w-[1140px] items-center justify-between gap-4 px-6 sm:px-10 lg:px-12">
        <div className="inline-flex min-w-0 items-center gap-2">
          <span
            translate="no"
            className="text-[15px] font-semibold tracking-tight text-ink"
          >
            deservehy
          </span>
          <SeasonBrandIcon
            season={season}
            className="h-3.5 w-3.5 -translate-y-0.5 shrink-0"
          />
        </div>

        <div className="rounded-full border border-border/70 bg-canvas/80 px-2.5 py-1 backdrop-blur-md">
          <ThemeSwitcher />
        </div>
      </header>

      {/* Main full-viewport stage */}
      <main
        id="landing-main"
        className="relative z-10 flex flex-1 items-center"
      >
        <div className="mx-auto w-full max-w-[1140px] px-6 pt-28 pb-12 sm:px-10 sm:pt-20 sm:pb-20 lg:px-12 lg:pt-6 lg:pb-28">
          <div className="max-w-[620px]">
            <h1 className="text-4xl font-bold leading-[1.18] tracking-tight text-ink sm:text-5xl lg:text-[54px]">
              <span className="whitespace-nowrap">你好，我是</span>{' '}
              <span translate="no" className="whitespace-nowrap">
                deservehy
              </span>
            </h1>

            <p className="mt-5 text-[15.5px] leading-relaxed text-ink-secondary sm:text-[16.5px]">
              欢迎来到我的个人小站。全栈与 AI 工具折腾者，平时写点效率工具。
            </p>

            <p className="mt-2.5 text-[14px] leading-relaxed text-ink-muted sm:text-[15px]">
              这里每天整理值得一看的国内与国外精选资讯、GitHub 开源热点，也记录折腾路上的点滴。
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => navigate('/home')}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-btn-primary-bg px-6 text-[13.5px] font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover"
              >
                <span>进入小站</span>
                <ArrowRightIcon className="h-4 w-4" />
              </button>

              {!IS_STATIC_MODE &&
                (adminAuthenticated ? (
                  <>
                    <button
                      type="button"
                      onClick={() => navigate('/admin')}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border-strong bg-surface/80 px-5 text-[13.5px] font-medium text-ink transition-colors hover:border-accent"
                    >
                      <ShieldCheckIcon className="h-4 w-4 text-accent" />
                      <span>进入工作台</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onAdminLogout();
                      }}
                      className="inline-flex h-10 items-center gap-1.5 px-2 text-xs text-ink-muted transition-colors hover:text-ink"
                    >
                      <LogOutIcon className="h-3.5 w-3.5" />
                      <span>退出</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLoginOpen(true)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border-strong bg-surface/80 px-5 text-[13.5px] font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink"
                  >
                    <LockIcon className="h-3.5 w-3.5" />
                    <span>管理员登录</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      </main>

      {/* Minimal floating footer */}
      <footer className="relative z-10 py-7">
        <div className="mx-auto flex w-full max-w-[1140px] items-center px-6 text-xs text-ink-muted sm:px-10 lg:px-12">
          <span translate="no">© deservehy</span>
        </div>
      </footer>

      {!IS_STATIC_MODE && (
        <AdminLoginModal
          open={loginOpen}
          configured={adminConfigured}
          onClose={() => setLoginOpen(false)}
          onSuccess={() => {
            setLoginOpen(false);
            onAdminLoginSuccess();
            navigate('/admin');
          }}
        />
      )}
    </div>
  );
}
