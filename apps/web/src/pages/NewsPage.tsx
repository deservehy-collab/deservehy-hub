import type {
  MetaResponse,
  NewsDateSummary,
  NewsItem,
  NewsRegionFilter,
  PublicSource,
} from '@hub/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MessageSquareIcon,
  SearchIcon,
  XIcon,
} from '../components/Icons';
import { SafeExternalLink } from '../components/SafeExternalLink';
import {
  formatShanghaiShort,
  getNews,
  getNewsDates,
  getPublicSources,
  IS_STATIC_MODE,
  translateNewsBatch,
} from '../lib/api';
import { cacheNewsItems } from '../lib/newsCache';
import { interleaveBySource } from '../lib/newsHelpers';
import { getBilingualNews, useNewsLang } from '../lib/newsLang';
import { navigate, withBase } from '../lib/router';

const REGION_OPTIONS: Array<{ value: NewsRegionFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'domestic', label: '国内' },
  { value: 'international', label: '国外' },
];

const PAGE_LIMIT = 24;

interface NewsPageProps {
  meta: MetaResponse | null;
}

export function NewsPage({ meta }: NewsPageProps) {
  const [newsLang, setNewsLang] = useNewsLang();
  const [region, setRegion] = useState<NewsRegionFilter>('all');
  const [date, setDate] = useState<string>('');
  const [selectedSourceId, setSelectedSourceId] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [publicSources, setPublicSources] = useState<PublicSource[]>([]);
  const [dates, setDates] = useState<NewsDateSummary[]>([]);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attemptedTranslateRef = useRef(new Set<string>());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    getNewsDates(controller.signal)
      .then((res) => setDates(res.dates))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      });
    getPublicSources(controller.signal)
      .then((res) => setPublicSources(res.items))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    getNews(
      {
        region,
        sourceId: selectedSourceId ?? undefined,
        date: date || undefined,
        q: query || undefined,
        page,
        limit: PAGE_LIMIT,
      },
      controller.signal,
    )
      .then((res) => {
        cacheNewsItems(res.items);
        setItems(res.items);
        setTotal(res.total);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : '加载资讯失败，请稍后重试');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [region, selectedSourceId, date, query, page]);

  const displayedItems = useMemo(() => {
    if (region === 'all' && !query && selectedSourceId === null) {
      return interleaveBySource(items);
    }
    return items;
  }, [items, selectedSourceId, region, query]);

  // 即时按需翻译当前页前 10 条缺少目标译文的条目（静态模式下跳过）
  useEffect(() => {
    if (IS_STATIC_MODE || loading || displayedItems.length === 0) return;
    const missingIds = displayedItems
      .filter((item) => {
        const needs =
          newsLang === 'en'
            ? item.region === 'domestic' && !item.titleEn?.trim()
            : item.region === 'international' && !item.titleZh?.trim();
        return needs && !attemptedTranslateRef.current.has(`${item.id}:${newsLang}`);
      })
      .slice(0, 10)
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
        setItems((prev) => prev.map((it) => byId.get(it.id) ?? it));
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
  }, [loading, displayedItems, newsLang]);

  const missingTargetTranslations = useMemo(() => {
    if (loading || translating || displayedItems.length === 0) return false;
    const candidates =
      newsLang === 'en'
        ? displayedItems.filter((item) => item.region === 'domestic')
        : displayedItems.filter((item) => item.region === 'international');
    if (candidates.length === 0) return false;
    return candidates.every((item) =>
      newsLang === 'en' ? !item.titleEn?.trim() : !item.titleZh?.trim(),
    );
  }, [loading, translating, displayedItems, newsLang]);

  const selectedSourceName =
    selectedSourceId !== null
      ? publicSources.find((s) => s.id === selectedSourceId)?.name ??
        meta?.sources.find((s) => s.id === selectedSourceId)?.name ??
        null
      : null;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));
  const hasFilters =
    region !== 'all' || Boolean(date) || Boolean(query) || selectedSourceId !== null;

  const resetFilters = () => {
    setRegion('all');
    setDate('');
    setSelectedSourceId(null);
    setSearchInput('');
    setQuery('');
    setPage(1);
  };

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
    <div className="mx-auto max-w-[1140px] px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-12">
        {/* Left Archive Feed */}
        <div className="min-w-0 space-y-5">
          <section className="flex flex-col gap-4 pb-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
                新闻归档
              </h1>
              <p className="mt-1 text-xs tabular-nums text-ink-muted">
                共 {total} 条资讯 · 默认按来源穿插展示
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div
                role="group"
                aria-label="区域筛选"
                className="inline-flex items-center gap-3 text-xs"
              >
                {REGION_OPTIONS.map((opt) => {
                  const active = region === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setRegion(opt.value);
                        setSelectedSourceId(null);
                        setPage(1);
                      }}
                      className={
                        active
                          ? 'border-b-2 border-accent pb-0.5 font-medium text-ink transition-colors'
                          : 'border-b-2 border-transparent pb-0.5 text-ink-muted transition-colors hover:text-ink'
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label="展示语言"
                title={
                  missingTargetTranslations
                    ? '当前列表暂未生成对应译文，可在工作台执行翻译任务'
                    : undefined
                }
                className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px]"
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

              <label className="relative block w-full sm:w-52">
                <span className="sr-only">搜索标题或摘要</span>
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  name="news-search"
                  autoComplete="off"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="搜索标题或摘要…"
                  className="flat-soft h-8 w-full rounded-full pl-8 pr-7 text-xs text-ink placeholder:text-ink-muted focus:border-border-strong"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      setSearchInput('');
                      setQuery('');
                      setPage(1);
                    }}
                    className="absolute top-1/2 right-1.5 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted hover:text-ink"
                  >
                    <XIcon className="h-3 w-3" />
                  </button>
                )}
              </label>
            </div>
          </section>

          {(date || selectedSourceName) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-ink-muted">当前筛选：</span>
              {date && (
                <button
                  type="button"
                  onClick={() => {
                    setDate('');
                    setPage(1);
                  }}
                  className="flat-soft inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium tabular-nums text-ink hover:border-border-strong"
                >
                  日期 {date}
                  <XIcon className="h-3 w-3 text-ink-muted" />
                </button>
              )}
              {selectedSourceName && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSourceId(null);
                    setPage(1);
                  }}
                  className="flat-soft inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium text-ink hover:border-border-strong"
                >
                  来源 {selectedSourceName}
                  <XIcon className="h-3 w-3 text-ink-muted" />
                </button>
              )}
              <button
                type="button"
                onClick={resetFilters}
                className="font-medium text-accent-ink hover:underline underline-offset-4"
              >
                清空全部
              </button>
            </div>
          )}

          {translating ? (
            <p className="text-[11px] text-ink-muted">正在即时翻译…</p>
          ) : missingTargetTranslations ? (
            <p className="text-[11px] text-ink-muted">
              {IS_STATIC_MODE
                ? '部分条目暂未生成译文，将在下次定时更新时补齐。'
                : '当前条目暂未生成译文，可在工作台执行一轮翻译加工。'}
            </p>
          ) : null}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger-ink"
            >
              {error}
            </div>
          )}

          <div aria-live="polite" className="sr-only">
            {loading
              ? '正在加载资讯…'
              : `当前显示 ${displayedItems.length} 条资讯，共 ${total} 条`}
          </div>

          {loading ? (
            <div className="divide-y divide-border border-b border-border">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="space-y-2 py-4">
                  <div className="h-4 w-4/5 animate-pulse rounded bg-surface-soft" />
                  <div className="h-3 w-2/5 animate-pulse rounded bg-surface-soft" />
                </div>
              ))}
            </div>
          ) : displayedItems.length === 0 ? (
            <div className="border-b border-border py-14 text-center">
              <p className="text-sm text-ink-secondary">
                当前筛选条件下没有找到资讯条目。
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 inline-flex h-8 items-center rounded-full border border-border-strong bg-surface px-4 text-xs font-medium text-ink hover:border-ink"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          ) : (
            <ol className="divide-y divide-border border-b border-border">
              {displayedItems.map((item) => {
                const isDomestic = item.region === 'domestic';
                const view = getBilingualNews(item, newsLang);
                return (
                  <li key={item.id} className="group py-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <a
                          href={withBase(`/news/${item.id}`)}
                          onClick={(e) => openDetail(e, item)}
                          className="block text-[15px] font-medium leading-snug text-ink transition-colors group-hover:text-accent"
                        >
                          {view.title}
                        </a>

                        {view.summary && (
                          <p className="mt-1.5 max-w-[70ch] text-[13.5px] leading-relaxed text-ink-secondary line-clamp-2">
                            {view.summary}
                          </p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] tabular-nums text-ink-muted">
                          <span
                            className={
                              isDomestic
                                ? 'rounded bg-domestic-bg px-1.5 py-0.5 font-medium text-domestic-ink'
                                : 'rounded bg-intl-bg px-1.5 py-0.5 font-medium text-intl-ink'
                            }
                          >
                            {isDomestic ? '国内' : '国外'}
                          </span>
                          <span>{item.sourceName ?? '资讯来源'}</span>
                          {item.score !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>▲{item.score}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatShanghaiShort(item.publishedAt)}</span>
                          {item.extraUrl && (
                            <>
                              <span aria-hidden="true">·</span>
                              <SafeExternalLink
                                href={item.extraUrl}
                                className="inline-flex items-center gap-1 hover:text-ink"
                              >
                                <MessageSquareIcon className="h-3 w-3" />
                                讨论
                              </SafeExternalLink>
                            </>
                          )}
                        </div>
                      </div>

                      <SafeExternalLink
                        href={item.originalUrl}
                        aria-label={`阅读原文：${item.title}`}
                        className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
                      >
                        <ArrowUpRightIcon className="h-3.5 w-3.5" />
                      </SafeExternalLink>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {!loading && total > 0 && (
            <nav
              aria-label="分页"
              className="flex flex-col items-center justify-between gap-3 pt-2 text-xs text-ink-muted sm:flex-row"
            >
              <span className="font-mono tabular-nums">
                {total} items · page {page} / {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="flat-card inline-flex h-8 items-center gap-1 rounded-full px-3 font-medium text-ink transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeftIcon className="h-3.5 w-3.5" />
                  上一页
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="flat-card inline-flex h-8 items-center gap-1 rounded-full px-3 font-medium text-ink transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-40"
                >
                  下一页
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </nav>
          )}
        </div>

        {/* Right Archive Sidebar */}
        <aside className="space-y-8 lg:sticky lg:top-[76px]">
          <section>
            <div className="flex items-center justify-between pb-3">
              <h2 className="text-xs font-semibold text-ink">日期归档</h2>
              {date && (
                <button
                  type="button"
                  onClick={() => {
                    setDate('');
                    setPage(1);
                  }}
                  className="text-xs text-accent-ink hover:underline"
                >
                  全部
                </button>
              )}
            </div>

            {dates.length === 0 ? (
              <p className="text-xs text-ink-muted">暂无日期数据</p>
            ) : (
              <ul className="divide-y divide-border border-t border-b border-border">
                {dates.slice(0, 12).map((d) => {
                  const active = date === d.date;
                  return (
                    <li key={d.date}>
                      <button
                        type="button"
                        onClick={() => {
                          setDate(active ? '' : d.date);
                          setPage(1);
                        }}
                        className={
                          active
                            ? 'flex w-full items-center justify-between py-2.5 text-xs font-semibold text-accent-ink'
                            : 'flex w-full items-center justify-between py-2.5 text-xs text-ink-secondary transition-colors hover:text-ink'
                        }
                      >
                        <span className="font-mono tabular-nums">{d.date}</span>
                        <span className="tabular-nums text-ink-muted">
                          {d.count}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {publicSources.length > 0 && (
            <section>
              <div className="flex items-center justify-between pb-3">
                <h2 className="text-xs font-semibold text-ink">信源筛选</h2>
                {selectedSourceId !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSourceId(null);
                      setPage(1);
                    }}
                    className="text-xs text-accent-ink hover:underline"
                  >
                    重置
                  </button>
                )}
              </div>

              <ul className="space-y-1.5">
                {publicSources.map((src) => {
                  const health = meta?.sources.find((m) => m.id === src.id);
                  const isOk = Boolean(health?.lastFetchedAt) && !health?.lastError;
                  const isErr = Boolean(health?.lastError);
                  const active = selectedSourceId === src.id;
                  return (
                    <li key={src.id}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedSourceId(active ? null : src.id);
                          setPage(1);
                        }}
                        className={
                          active
                            ? 'flex w-full items-center justify-between rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent-ink'
                            : 'flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-ink-secondary transition-colors hover:bg-surface-soft hover:text-ink'
                        }
                      >
                        <span className="truncate">{src.name}</span>
                        {health && (
                          <span
                            aria-hidden="true"
                            className={
                              isOk
                                ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-status-ok'
                                : isErr
                                  ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-status-err'
                                  : 'h-1.5 w-1.5 shrink-0 rounded-full bg-status-warn'
                            }
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
