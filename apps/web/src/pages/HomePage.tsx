import type {
  GithubTrend,
  GithubTrendCategory,
  NewsItem,
  NewsRegionFilter,
} from '@hub/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  SearchIcon,
  StarFilledIcon,
  XIcon,
} from '../components/Icons';
import { SafeExternalLink } from '../components/SafeExternalLink';
import { SeasonalPoem } from '../components/SeasonalPoem';
import { getGithubTrends, getNews, IS_STATIC_MODE, translateNewsBatch } from '../lib/api';
import { cacheNewsItems } from '../lib/newsCache';
import {
  formatTimeHM,
  interleaveBySource,
  shortenSourceName,
} from '../lib/newsHelpers';
import { getBilingualNews, useNewsLang } from '../lib/newsLang';
import { navigate, withBase } from '../lib/router';
import { SEASON_META, useTheme } from '../lib/theme';

const REGION_TABS: Array<{ value: NewsRegionFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'domestic', label: '国内' },
  { value: 'international', label: '国外' },
];

const CURATED_COUNT = 6;
const RADAR_COUNT = 3;
const numberFormatter = new Intl.NumberFormat('en-US');

export function HomePage() {
  const { season } = useTheme();
  const seasonInfo = SEASON_META[season];
  const [newsLang, setNewsLang] = useNewsLang();

  const [region, setRegion] = useState<NewsRegionFilter>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [newsTotal, setNewsTotal] = useState(0);
  const [newsLoading, setNewsLoading] = useState(true);
  const [translating, setTranslating] = useState(false);
  const attemptedTranslateRef = useRef(new Set<string>());

  const [githubCategory, setGithubCategory] =
    useState<GithubTrendCategory>('new');
  const [repos, setRepos] = useState<GithubTrend[]>([]);
  const [reposLoading, setReposLoading] = useState(true);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(searchInput.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    setNewsLoading(true);
    getNews(
      {
        region,
        q: query || undefined,
        page: 1,
        limit: 24,
      },
      controller.signal,
    )
      .then((res) => {
        cacheNewsItems(res.items);
        setNewsItems(res.items);
        setNewsTotal(res.total);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setNewsLoading(false);
        }
      });
    return () => controller.abort();
  }, [region, query]);

  useEffect(() => {
    const controller = new AbortController();
    setReposLoading(true);
    getGithubTrends({ category: githubCategory }, controller.signal)
      .then((res) => setRepos(res.items.slice(0, RADAR_COUNT)))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setReposLoading(false);
        }
      });
    return () => controller.abort();
  }, [githubCategory]);

  const curatedNews = useMemo(() => {
    const ordered =
      region === 'all' && !query ? interleaveBySource(newsItems) : newsItems;
    return ordered.slice(0, CURATED_COUNT);
  }, [newsItems, region, query]);

  // 即时按需翻译当前首页可见的缺失译文条目（静态模式下跳过，直接使用定时任务预先生成的译文）
  useEffect(() => {
    if (IS_STATIC_MODE || newsLoading || curatedNews.length === 0) return;
    const missingIds = curatedNews
      .filter((item) => {
        const needs =
          newsLang === 'en'
            ? item.region === 'domestic' && !item.titleEn?.trim()
            : item.region === 'international' && !item.titleZh?.trim();
        return needs && !attemptedTranslateRef.current.has(`${item.id}:${newsLang}`);
      })
      .map((item) => item.id);

    if (missingIds.length === 0) return;
    for (const id of missingIds) {
      attemptedTranslateRef.current.add(`${id}:${newsLang}`);
    }

    const controller = new AbortController();
    setTranslating(true);
    translateNewsBatch(missingIds, newsLang, controller.signal)
      .then((res) => {
        if (res.items.length === 0) return;
        cacheNewsItems(res.items);
        const byId = new Map(res.items.map((it) => [it.id, it]));
        setNewsItems((prev) => prev.map((it) => byId.get(it.id) ?? it));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setTranslating(false);
        }
      });

    return () => controller.abort();
  }, [newsLoading, curatedNews, newsLang]);

  const missingTargetTranslations = useMemo(() => {
    if (newsLoading || translating || curatedNews.length === 0) return false;
    const candidates =
      newsLang === 'en'
        ? curatedNews.filter((item) => item.region === 'domestic')
        : curatedNews.filter((item) => item.region === 'international');
    if (candidates.length === 0) return false;
    return candidates.every((item) =>
      newsLang === 'en' ? !item.titleEn?.trim() : !item.titleZh?.trim(),
    );
  }, [newsLoading, translating, curatedNews, newsLang]);

  const openDetail = (
    e: React.MouseEvent<HTMLAnchorElement>,
    item: NewsItem,
  ) => {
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
    navigate(`/news/${item.id}`, { item });
  };

  return (
    <div className="relative">
      {/* Viewport-edge seasonal botanical branch sweeping from upper-right */}
      <img
        src={seasonInfo.image}
        alt=""
        width={640}
        height={400}
        className="hero-season-art pointer-events-none absolute -top-1 right-0 z-0 max-h-[110px] w-[150px] select-none object-contain object-right-top opacity-70 sm:-top-2 sm:max-h-[270px] sm:w-[300px] sm:opacity-80 md:w-[380px] md:opacity-92 lg:-top-4 lg:max-h-[330px] lg:w-[460px] xl:w-[540px]"
      />

      {/* 1. Spacious Personal Hero (borderless, open flow) */}
      <section className="relative z-10 mx-auto max-w-[1140px] px-5 pt-20 pb-9 sm:px-8 sm:pt-14 sm:pb-11 lg:px-10 lg:pt-16 lg:pb-12">
        <div className="max-w-[680px]">
          <h1 className="text-3xl font-bold leading-[1.2] tracking-tight text-ink sm:text-[42px]">
            你好，我是 <span translate="no">deservehy</span>
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-secondary">
            全栈与 AI 工具折腾者，平时写点效率工具，每天顺手整理值得看的信息。
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-4">
            <SafeExternalLink
              href="https://github.com/deservehy-collab"
              className="inline-flex h-8.5 items-center gap-1 rounded-full border border-border-strong bg-surface/80 px-4 text-xs font-medium text-ink transition-colors hover:border-ink"
            >
              GitHub
              <ArrowUpRightIcon className="h-3.5 w-3.5 text-ink-muted" />
            </SafeExternalLink>
            <a
              href={withBase('/about')}
              onClick={(e) => {
                e.preventDefault();
                navigate('/about');
              }}
              className="text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
            >
              关于我
            </a>
          </div>

          <div className="mt-5 inline-flex items-center gap-2 text-xs text-ink-muted">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
            />
            <span>{seasonInfo.phenology}</span>
          </div>

          <SeasonalPoem />
        </div>
      </section>

      {/* 2. Borderless Two-Column Reading Section (intra-column row hairlines ONLY) */}
      <section className="relative z-10 mx-auto max-w-[1140px] px-5 pt-4 pb-4 sm:px-8 lg:px-10 lg:pt-6">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)] lg:gap-14">
          {/* Left ~65%: 今日精选阅读 */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <h2 className="text-[14.5px] font-semibold text-ink">今日精选阅读</h2>

              <div className="flex items-center gap-3.5">
                <div
                  role="group"
                  aria-label="筛选区域"
                  className="inline-flex items-center gap-3.5 text-xs"
                >
                  {REGION_TABS.map((tab) => {
                    const active = region === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRegion(tab.value)}
                        className={
                          active
                            ? 'relative pb-1 font-medium text-ink transition-colors after:absolute after:bottom-0 after:left-1/2 after:h-[2px] after:w-4 after:-translate-x-1/2 after:rounded-full after:bg-accent'
                            : 'pb-1 text-ink-muted transition-colors hover:text-ink'
                        }
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  role="group"
                  aria-label="标题语言"
                  title={
                    missingTargetTranslations
                      ? '当前列表暂未生成对应译文，可在工作台执行翻译任务'
                      : undefined
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-border px-1.5 py-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    aria-pressed={newsLang === 'zh'}
                    onClick={() => setNewsLang('zh')}
                    className={
                      newsLang === 'zh'
                        ? 'font-semibold text-ink'
                        : 'text-ink-muted hover:text-ink'
                    }
                  >
                    中
                  </button>
                  <span aria-hidden="true" className="text-border-strong">
                    /
                  </span>
                  <button
                    type="button"
                    aria-pressed={newsLang === 'en'}
                    onClick={() => setNewsLang('en')}
                    className={
                      newsLang === 'en'
                        ? 'font-semibold text-ink'
                        : 'text-ink-muted hover:text-ink'
                    }
                  >
                    EN
                  </button>
                </div>

                {searchOpen ? (
                  <label className="relative inline-flex items-center">
                    <span className="sr-only">搜索精选阅读</span>
                    <SearchIcon className="pointer-events-none h-3.5 w-3.5 text-ink-muted" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      name="home-news-search"
                      autoComplete="off"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      onBlur={() => {
                        if (!searchInput.trim()) setSearchOpen(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setSearchInput('');
                          setQuery('');
                          setSearchOpen(false);
                        }
                      }}
                      placeholder="搜索…"
                      className="w-24 border-b border-border-strong bg-transparent py-0.5 pl-1.5 pr-4 text-xs text-ink placeholder:text-ink-muted focus:border-accent sm:w-28"
                    />
                    <button
                      type="button"
                      aria-label="关闭搜索"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setSearchInput('');
                        setQuery('');
                        setSearchOpen(false);
                      }}
                      className="absolute right-0 text-ink-muted hover:text-ink"
                    >
                      <XIcon className="h-3 w-3" />
                    </button>
                  </label>
                ) : (
                  <button
                    type="button"
                    aria-label="搜索资讯"
                    onClick={() => setSearchOpen(true)}
                    className="inline-flex h-6 items-center gap-1 rounded-full px-1 text-xs text-ink-muted transition-colors hover:text-ink"
                  >
                    <SearchIcon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">搜索</span>
                  </button>
                )}
              </div>
            </div>

            {translating ? (
              <p className="pt-2 text-[11px] text-ink-muted">正在即时翻译…</p>
            ) : missingTargetTranslations ? (
              <p className="pt-2 text-[11px] text-ink-muted">
                {IS_STATIC_MODE
                  ? '部分条目暂未生成译文，将在下次定时更新时补齐。'
                  : '当前条目暂未生成译文，可在工作台执行一轮翻译加工。'}
              </p>
            ) : null}

            {newsLoading ? (
              <div className="divide-y divide-border">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="flex items-center gap-4 py-3.5">
                    <div className="h-4 w-5 shrink-0 animate-pulse rounded bg-surface-soft" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-4/5 animate-pulse rounded bg-surface-soft" />
                      <div className="h-3 w-1/3 animate-pulse rounded bg-surface-soft" />
                    </div>
                  </div>
                ))}
              </div>
            ) : curatedNews.length === 0 ? (
              <div className="border-b border-border py-10 text-center text-xs text-ink-muted">
                没有找到匹配的资讯，试试清空搜索或切换筛选。
              </div>
            ) : (
              <ol className="divide-y divide-border border-b border-border">
                {curatedNews.map((item, idx) => {
                  const view = getBilingualNews(item, newsLang);
                  return (
                    <li key={item.id} className="group flex items-center gap-4 py-3">
                      <span className="w-5 shrink-0 font-mono text-xs tabular-nums text-ink-muted">
                        {String(idx + 1).padStart(2, '0')}
                      </span>

                      <div className="min-w-0 flex-1">
                        <a
                          href={withBase(`/news/${item.id}`)}
                          onClick={(e) => openDetail(e, item)}
                          className="block text-[14px] font-medium leading-snug text-ink transition-colors group-hover:text-accent"
                        >
                          {view.title}
                        </a>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] tabular-nums text-ink-muted">
                          <span>{item.region === 'domestic' ? 'CN' : 'INTL'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{shortenSourceName(item.sourceName)}</span>
                          {item.score !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>▲{item.score}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatTimeHM(item.publishedAt)}</span>
                        </div>
                      </div>

                      <SafeExternalLink
                        href={item.originalUrl}
                        aria-label={`打开原文：${view.title}`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
                      >
                        <ArrowUpRightIcon className="h-3.5 w-3.5" />
                      </SafeExternalLink>
                    </li>
                  );
                })}
              </ol>
            )}

            <div className="mt-3.5 flex justify-end">
              <a
                href={withBase('/news')}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/news');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent-ink transition-colors hover:underline underline-offset-4"
              >
                <span className="tabular-nums">
                  查看全部 {newsTotal > 0 ? `${newsTotal} 条` : '资讯'}
                </span>
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {/* Right ~35%: GitHub 开源雷达 (Top 3 only on homepage) */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-3">
                <h2 className="text-[14.5px] font-semibold text-ink">
                  GitHub 开源雷达
                </h2>
                <div
                  role="group"
                  aria-label="榜单切换"
                  className="inline-flex items-center gap-2 text-xs"
                >
                  {(
                    [
                      { value: 'new', label: '新项目' },
                      { value: 'rising', label: '爆火' },
                    ] as const
                  ).map((tab) => {
                    const active = githubCategory === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setGithubCategory(tab.value)}
                        className={
                          active
                            ? 'font-medium text-accent-ink underline decoration-accent decoration-2 underline-offset-4'
                            : 'text-ink-muted transition-colors hover:text-ink'
                        }
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <a
                href={withBase('/github')}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/github');
                }}
                className="inline-flex items-center gap-1 text-xs text-ink-muted transition-colors hover:text-ink"
              >
                全部
                <ArrowRightIcon className="h-3 w-3" />
              </a>
            </div>

            {reposLoading ? (
              <div className="divide-y divide-border">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="space-y-2 py-3.5">
                    <div className="h-4 w-3/4 animate-pulse rounded bg-surface-soft" />
                    <div className="h-3 w-1/4 animate-pulse rounded bg-surface-soft" />
                  </div>
                ))}
              </div>
            ) : repos.length === 0 ? (
              <div className="py-8 text-xs text-ink-muted">
                暂无开源仓库快照
              </div>
            ) : (
              <ul className="divide-y divide-border border-b border-border">
                {repos.map((repo) => (
                  <li key={repo.id}>
                    <a
                      href={withBase(`/github/${repo.id}`)}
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
                        navigate(`/github/${repo.id}`);
                      }}
                      title={repo.repoFullName}
                      className="group flex items-start justify-between gap-3 py-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          translate="no"
                          className="truncate text-[13.5px] font-medium text-ink transition-colors group-hover:text-accent"
                        >
                          {repo.repoFullName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-muted">
                          <span>{repo.language ?? 'Other'}</span>
                          {githubCategory === 'rising' &&
                            repo.starsDelta !== null &&
                            repo.starsDelta !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums text-accent-ink">
                                  本周 +{numberFormatter.format(repo.starsDelta)}
                                </span>
                              </>
                            )}
                          {repo.aiStatus === 'done' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-accent-ink">AI 导读</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-medium tabular-nums text-ink-secondary">
                        <StarFilledIcon className="h-3.5 w-3.5 text-ink-muted" />
                        {numberFormatter.format(repo.stars)}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
