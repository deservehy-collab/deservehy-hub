import type { NewsItem } from '@hub/shared';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ChevronUpIcon,
  ClockIcon,
  MessageSquareIcon,
} from '../components/Icons';
import { SafeExternalLink } from '../components/SafeExternalLink';
import {
  formatShanghaiFull,
  formatShanghaiShort,
  IS_STATIC_MODE,
  translateNewsBatch,
} from '../lib/api';
import { cacheNewsItems, resolveNewsItemById } from '../lib/newsCache';
import { getBilingualNews, useNewsLang } from '../lib/newsLang';
import { navigate, withBase } from '../lib/router';

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

interface NewsDetailPageProps {
  id: number;
}

export function NewsDetailPage({ id }: NewsDetailPageProps) {
  const [newsLang, setNewsLang] = useNewsLang();
  const [item, setItem] = useState<NewsItem | null>(null);
  const [related, setRelated] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attemptedTranslateRef = useRef(new Set<string>());

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    resolveNewsItemById(id, controller.signal)
      .then((res) => {
        setItem(res.item);
        setRelated(res.related);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : '读取新闻失败，请稍后重试');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [id]);

  // 详情页按需即时翻译当前文章（静态模式下跳过）
  useEffect(() => {
    if (IS_STATIC_MODE || loading || !item) return;
    const targetLang: 'zh' | 'en' =
      item.region === 'international' ? 'zh' : 'en';
    const needs =
      targetLang === 'zh' ? !item.titleZh?.trim() : !item.titleEn?.trim();
    const key = `${item.id}:${targetLang}`;
    if (!needs || attemptedTranslateRef.current.has(key)) return;
    attemptedTranslateRef.current.add(key);

    const controller = new AbortController();
    setTranslating(true);
    translateNewsBatch([item.id], targetLang, controller.signal)
      .then((res) => {
        const fresh = res.items.find((x) => x.id === item.id);
        if (fresh) {
          cacheNewsItems([fresh]);
          setItem(fresh);
        }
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
  }, [loading, item, newsLang]);

  const openNeighbor = (
    e: React.MouseEvent<HTMLAnchorElement>,
    target: NewsItem,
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
    navigate(`/news/${target.id}`, { item: target });
  };

  return (
    <div className="mx-auto max-w-[1140px] px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_270px] lg:gap-12">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <a
              href={withBase('/news')}
              onClick={(e) => {
                e.preventDefault();
                navigate('/news');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
            >
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              返回新闻归档
            </a>

            <div
              role="group"
              aria-label="阅读语言"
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
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger-ink"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-4 border-t border-border pt-6">
              <div className="h-5 w-32 animate-pulse rounded bg-surface-soft" />
              <div className="h-8 w-4/5 animate-pulse rounded bg-surface-soft" />
              <div className="h-4 w-full animate-pulse rounded bg-surface-soft" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-surface-soft" />
            </div>
          ) : !item ? (
            <div className="border-t border-border py-16 text-center">
              <h1 className="text-base font-semibold text-ink">未找到该条资讯</h1>
              <p className="mt-2 text-sm text-ink-muted">
                该条目可能已不在近期抓取批次中。
              </p>
              <button
                type="button"
                onClick={() => navigate('/news')}
                className="mt-5 inline-flex h-9 items-center rounded-full border border-border-strong bg-surface px-5 text-xs font-medium text-ink hover:border-ink"
              >
                返回归档
              </button>
            </div>
          ) : (
            (() => {
              const view = getBilingualNews(item, newsLang);
              const showCounterpart =
                view.secondaryTitle && view.secondaryTitle !== view.title;
              return (
                <article className="border-t border-border pt-6">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span
                      className={
                        item.region === 'domestic'
                          ? 'rounded bg-domestic-bg px-2 py-0.5 font-medium text-domestic-ink'
                          : 'rounded bg-intl-bg px-2 py-0.5 font-medium text-intl-ink'
                      }
                    >
                      {item.region === 'domestic' ? '国内' : '国外'}
                    </span>
                    {item.sourceName && (
                      <span className="text-ink-secondary">{item.sourceName}</span>
                    )}
                    {item.score !== null && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-score-bg px-2 py-0.5 font-medium tabular-nums text-score-ink">
                        <ChevronUpIcon className="h-3 w-3" />
                        {item.score} 热度
                      </span>
                    )}
                    <time className="inline-flex items-center gap-1 tabular-nums text-ink-muted">
                      <ClockIcon className="h-3.5 w-3.5" />
                      {formatShanghaiFull(item.publishedAt)}
                    </time>
                    {translating && (
                      <span className="text-[11px] text-ink-muted">
                        正在即时翻译…
                      </span>
                    )}
                  </div>

                  <h1 className="mt-4 text-2xl font-bold leading-snug tracking-tight text-ink sm:text-[28px]">
                    {view.title}
                  </h1>

                  <div className="mt-6">
                    {view.summary ? (
                      <p className="max-w-[68ch] text-[15.5px] leading-[1.9] text-ink-secondary">
                        {view.summary}
                      </p>
                    ) : (
                      <div className="flat-soft rounded-xl px-4 py-3.5 text-sm leading-relaxed text-ink-secondary">
                        该信源仅提供标题与外链讨论，本站按原则不抓取正文或补写摘要。点击下方按钮可前往原站阅读完整内容。
                      </div>
                    )}
                  </div>

                  {showCounterpart && (
                    <div className="mt-6 border-t border-border pt-4">
                      <div className="text-[11px] font-medium text-ink-muted">
                        {item.region === 'international'
                          ? newsLang === 'zh'
                            ? '英文原文'
                            : '中文参考译文'
                          : newsLang === 'en'
                            ? '中文原文'
                            : 'English Translation'}
                      </div>
                      <p className="mt-1.5 text-[14px] font-medium leading-snug text-ink-muted">
                        {view.secondaryTitle}
                      </p>
                      {view.secondarySummary &&
                        view.secondarySummary !== view.summary && (
                          <p className="mt-1.5 max-w-[68ch] text-[13px] leading-relaxed text-ink-muted">
                            {view.secondarySummary}
                          </p>
                        )}
                    </div>
                  )}

                  <div className="flat-card mt-8 rounded-xl p-5">
                    <div className="text-xs font-medium text-ink-secondary">
                      原文出处：{extractHostname(item.originalUrl)}
                    </div>
                    <p className="mt-1 truncate font-mono text-[11.5px] text-ink-muted">
                      {item.originalUrl}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <SafeExternalLink
                        href={item.originalUrl}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-btn-primary-bg px-4 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover"
                      >
                        前往原网站阅读全文
                        <ArrowUpRightIcon className="h-3.5 w-3.5" />
                      </SafeExternalLink>
                      {item.extraUrl && (
                        <SafeExternalLink
                          href={item.extraUrl}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-ink"
                        >
                          <MessageSquareIcon className="h-3.5 w-3.5 text-ink-muted" />
                          查看社区讨论
                        </SafeExternalLink>
                      )}
                    </div>
                  </div>
                </article>
              );
            })()
          )}
        </div>

        {/* Right Related List */}
        <aside className="lg:sticky lg:top-[76px]">
          <h2 className="pb-3 text-xs font-semibold text-ink">同批次其他资讯</h2>
          {related.length === 0 ? (
            <p className="text-xs text-ink-muted">暂无相关条目</p>
          ) : (
            <ul className="divide-y divide-border border-t border-b border-border">
              {related.map((other) => {
                const otherView = getBilingualNews(other, newsLang);
                return (
                  <li key={other.id}>
                    <a
                      href={withBase(`/news/${other.id}`)}
                      onClick={(e) => openNeighbor(e, other)}
                      className="group block py-3"
                    >
                      <div className="text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent line-clamp-2">
                        {otherView.title}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11.5px] text-ink-muted">
                        <span className="truncate">
                          {other.sourceName ?? '资讯'}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {formatShanghaiShort(other.publishedAt)}
                        </span>
                      </div>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
