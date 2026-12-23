import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type SeasonPref = 'auto' | Season;
export type Mode = 'light' | 'dark';
export type ModePref = 'auto' | Mode;

export const SEASON_STORAGE_KEY = 'deservehy-season';
export const MODE_STORAGE_KEY = 'deservehy-mode';

export const SEASON_ORDER: readonly Season[] = [
  'spring',
  'summer',
  'autumn',
  'winter',
] as const;

export interface SeasonMeta {
  id: Season;
  shortLabel: string;
  label: string;
  poeticTag: string;
  phenology: string;
  image: string;
  months: string;
}

const ASSET_BASE = import.meta.env.BASE_URL || '/';

export const SEASON_META: Record<Season, SeasonMeta> = {
  spring: {
    id: 'spring',
    shortLabel: '春',
    label: '春主题',
    poeticTag: '春 · 樱枝',
    phenology: '春分前后 · 风柔花浅 · 正在折腾：deservehy',
    image: `${ASSET_BASE}seasons/spring.webp?v=7`,
    months: '3–5 月',
  },
  summer: {
    id: 'summer',
    shortLabel: '夏',
    label: '夏主题',
    poeticTag: '夏 · 风铃',
    phenology: '夏至前后 · 日长风清 · 正在折腾：deservehy',
    image: `${ASSET_BASE}seasons/summer.webp?v=8`,
    months: '6–8 月',
  },
  autumn: {
    id: 'autumn',
    shortLabel: '秋',
    label: '秋主题',
    poeticTag: '秋 · 金枫',
    phenology: '秋分前后 · 天高气爽 · 正在折腾：deservehy',
    image: `${ASSET_BASE}seasons/autumn.webp?v=7`,
    months: '9–11 月',
  },
  winter: {
    id: 'winter',
    shortLabel: '冬',
    label: '冬主题',
    poeticTag: '冬 · 寒梅',
    phenology: '冬至前后 · 岁暮天寒 · 正在折腾：deservehy',
    image: `${ASSET_BASE}seasons/winter.webp?v=7`,
    months: '12–2 月',
  },
};

export const THEME_COLORS: Record<`${Season}-${Mode}`, string> = {
  'spring-light': '#FFFFFF',
  'spring-dark': '#15161B',
  'summer-light': '#FFFFFF',
  'summer-dark': '#12181E',
  'autumn-light': '#FFFFFF',
  'autumn-dark': '#17171B',
  'winter-light': '#FFFFFF',
  'winter-dark': '#131720',
};

function isSeason(value: string | null): value is Season {
  return (
    value === 'spring' ||
    value === 'summer' ||
    value === 'autumn' ||
    value === 'winter'
  );
}

function isMode(value: string | null): value is Mode {
  return value === 'light' || value === 'dark';
}

export function getAutoSeason(date: Date = new Date()): Season {
  const month = date.getMonth() + 1;
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

export function getAutoMode(): Mode {
  if (typeof window !== 'undefined') {
    try {
      if (window.matchMedia) {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        if (mq.matches) return 'dark';
        if (mq.media === '(prefers-color-scheme: dark)') return 'light';
      }
    } catch {
      // Fallback to local hour below
    }
  }
  const hour = new Date().getHours();
  return hour < 6 || hour >= 19 ? 'dark' : 'light';
}

function readStoredSeasonPref(): SeasonPref {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(SEASON_STORAGE_KEY);
    return isSeason(raw) ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

function readStoredModePref(): ModePref {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(MODE_STORAGE_KEY);
    return isMode(raw) ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

function applyThemeToDom(season: Season, mode: Mode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.season = season;
  root.dataset.mode = mode;
  root.style.colorScheme = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', THEME_COLORS[`${season}-${mode}`]);
  }
}

export interface ThemeContextValue {
  seasonPref: SeasonPref;
  modePref: ModePref;
  season: Season;
  mode: Mode;
  isAuto: boolean;
  setSeasonPref: (pref: SeasonPref) => void;
  setModePref: (pref: ModePref) => void;
  toggleMode: () => void;
  resetAuto: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [seasonPref, setSeasonPrefState] = useState<SeasonPref>(() =>
    readStoredSeasonPref(),
  );
  const [modePref, setModePrefState] = useState<ModePref>(() =>
    readStoredModePref(),
  );
  const [systemMode, setSystemMode] = useState<Mode>(() => getAutoMode());
  const [autoSeason, setAutoSeason] = useState<Season>(() => getAutoSeason());

  useEffect(() => {
    setAutoSeason(getAutoSeason());
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setSystemMode(event.matches ? 'dark' : 'light');
    };
    setSystemMode(mq.matches ? 'dark' : 'light');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  const season: Season = seasonPref === 'auto' ? autoSeason : seasonPref;
  const mode: Mode = modePref === 'auto' ? systemMode : modePref;
  const isAuto = seasonPref === 'auto' && modePref === 'auto';

  useEffect(() => {
    applyThemeToDom(season, mode);
  }, [season, mode]);

  const setSeasonPref = useCallback((pref: SeasonPref) => {
    setSeasonPrefState(pref);
    try {
      if (pref === 'auto') {
        window.localStorage.removeItem(SEASON_STORAGE_KEY);
      } else {
        window.localStorage.setItem(SEASON_STORAGE_KEY, pref);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const setModePref = useCallback((pref: ModePref) => {
    setModePrefState(pref);
    try {
      if (pref === 'auto') {
        window.localStorage.removeItem(MODE_STORAGE_KEY);
      } else {
        window.localStorage.setItem(MODE_STORAGE_KEY, pref);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleMode = useCallback(() => {
    setModePref(mode === 'dark' ? 'light' : 'dark');
  }, [mode, setModePref]);

  const resetAuto = useCallback(() => {
    setSeasonPref('auto');
    setModePref('auto');
    setAutoSeason(getAutoSeason());
    setSystemMode(getAutoMode());
  }, [setSeasonPref, setModePref]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      seasonPref,
      modePref,
      season,
      mode,
      isAuto,
      setSeasonPref,
      setModePref,
      toggleMode,
      resetAuto,
    }),
    [
      seasonPref,
      modePref,
      season,
      mode,
      isAuto,
      setSeasonPref,
      setModePref,
      toggleMode,
      resetAuto,
    ],
  );

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
