import { SEASON_META, SEASON_ORDER, useTheme } from '../lib/theme';
import { MoonIcon, RotateCcwIcon, SunIcon } from './Icons';

export function ThemeSwitcher() {
  const { season, mode, isAuto, setSeasonPref, toggleMode, resetAuto } = useTheme();

  return (
    <div className="inline-flex shrink-0 items-center gap-2" role="group" aria-label="主题切换">
      <div
        className="inline-flex items-center gap-1"
        role="group"
        aria-label="季节主题"
      >
        {SEASON_ORDER.map((item) => {
          const active = season === item;
          const info = SEASON_META[item];
          return (
            <button
              key={item}
              type="button"
              onClick={() => setSeasonPref(item)}
              aria-label={`切换到${info.label}（${info.poeticTag}）`}
              aria-pressed={active}
              title={info.poeticTag}
              className={
                active
                  ? 'inline-flex h-5 w-5 items-center justify-center rounded-full ring-1 ring-border-strong transition-colors'
                  : 'inline-flex h-5 w-5 items-center justify-center rounded-full transition-colors hover:bg-surface-soft'
              }
            >
              <span
                aria-hidden="true"
                className={`season-dot-${item} ${
                  active ? 'h-2.5 w-2.5' : 'h-2 w-2 opacity-75'
                } rounded-full transition-opacity`}
              />
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={toggleMode}
        aria-label={mode === 'dark' ? '切换到白天模式' : '切换到黑夜模式'}
        title={mode === 'dark' ? '切换到白天模式' : '切换到黑夜模式'}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-soft hover:text-ink"
      >
        {mode === 'dark' ? (
          <SunIcon className="h-4 w-4" />
        ) : (
          <MoonIcon className="h-4 w-4" />
        )}
      </button>

      {!isAuto && (
        <button
          type="button"
          onClick={resetAuto}
          aria-label="恢复按月份和系统自动切换主题"
          title="恢复自动"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
        >
          <RotateCcwIcon className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
