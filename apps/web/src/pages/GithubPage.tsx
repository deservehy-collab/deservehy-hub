import type {
  GithubTrend,
  GithubTrendCategory,
  MetaResponse,
} from '@hub/shared';
import { useEffect, useState } from 'react';
import {
  ArrowUpRightIcon,
  CalendarIcon,
  ChevronDownIcon,
  ClockIcon,
  GitForkIcon,
  ScaleIcon,
  SearchIcon,
  StarIcon,
  XIcon,
} from '../components/Icons';
import { SafeExternalLink } from '../components/SafeExternalLink';
import {
  formatShanghaiFull,
  formatShanghaiShort,
  getGithubTrends,
} from '../lib/api';
import { navigate, withBase } from '../lib/router';

const numberFormatter = new Intl.NumberFormat('en-US');

function langSlug(lang: string): string {
  const lower = lang.trim().toLowerCase();
  if (lower === 'c++') return 'cpp';
  return lower.replace(/[^a-z0-9]/g, '');
}

function RepoName({ fullName }: { fullName: string }) {
  const slashIdx = fullName.indexOf('/');
  if (slashIdx === -1) {
    return <span className="truncate font-semibold text-ink">{fullName}</span>;
  }
  const owner = fullName.slice(0, slashIdx);
  const name = fullName.slice(slashIdx + 1);
  return (
    <span className="truncate" translate="no">
      <span className="font-normal text-ink-muted">{owner}/</span>
      <span className="font-semibold text-ink">{name}</span>
    </span>
  );
}

interface GithubPageProps {
  meta: MetaResponse | null;
}

export function GithubPage({ meta }: GithubPageProps) {
  const [category, setCategory] = useState<GithubTrendCategory>('new');
  const [date, setDate] = useState('');
  const [language, setLanguage] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');

  const [items, setItems] = useState<GithubTrend[]>([]);
  const [resolvedDate, setResolvedDate] = useState<string | null>(null);
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    getGithubTrends(
      {
        category,
        date: date || undefined,
        language: language || undefined,
        q: query || undefined,
      },
      controller.signal,
    )
      .then((res) => {
        setItems(res.items);
        setResolvedDate(res.date);
        setAvailableDates(res.availableDates);
        setLanguages(res.languages);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof Error ? err.message : '加载 GitHub 热点失败，请稍后重试',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [category, date, language, query]);

  const totalStars = items.reduce((sum, repo) => sum + repo.stars, 0);
  const hasFilters = Boolean(language) || Boolean(query);

  return (
    <div className="mx-auto max-w-[1140px] space-y-6 px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
      <section className="flex flex-col gap-4 pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-4">
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
              GitHub 开源雷达
            </h1>
            <div
              role="group"
              aria-label="榜单切换"
              className="inline-flex items-center rounded-full border border-border bg-surface p-0.5 text-xs"
            >
              {(
                [
                  { value: 'new', label: '本周新项目' },
                  { value: 'rising', label: '近期爆火' },
                ] as const
              ).map((opt) => {
                const active = category === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setCategory(opt.value);
                      setDate('');
                      setLanguage('');
                    }}
                    className={
                      active
                        ? 'rounded-full bg-accent-soft px-3.5 py-1 font-medium text-accent-ink'
                        : 'rounded-full px-3.5 py-1 text-ink-muted transition-colors hover:text-ink'
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-ink-muted">
            {category === 'new'
              ? '近 7 天新创建的高热度仓库快照'
              : 'GitHub Trending 本周飙升老仓库与新爆款'}{' '}
            · {items.length} 个上榜 ·{' '}
            {numberFormatter.format(totalStars)} Stars · 同步{' '}
            {formatShanghaiFull(meta?.lastGithubSyncAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label
            className={
              availableDates.length === 0
                ? 'flat-soft relative inline-flex h-8 w-fit items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink opacity-50'
                : 'flat-soft relative inline-flex h-8 w-fit items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent'
            }
          >
            <span className="sr-only">选择快照日期</span>
            <CalendarIcon className="h-3.5 w-3.5 text-ink-muted" />
            <span className="whitespace-nowrap font-mono tabular-nums">
              {availableDates.length === 0
                ? '暂无快照'
                : date || resolvedDate || availableDates[0]}
            </span>
            <ChevronDownIcon className="h-3.5 w-3.5 text-ink-muted" />
            <select
              name="github-date"
              value={date || resolvedDate || ''}
              onChange={(e) => {
                setDate(e.target.value);
                setLanguage('');
              }}
              disabled={availableDates.length === 0}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            >
              {availableDates.length === 0 ? (
                <option value="">暂无快照</option>
              ) : (
                availableDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="relative block w-full sm:w-56">
            <span className="sr-only">搜索仓库名、简介或标签</span>
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              name="github-search"
              autoComplete="off"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索仓库名、简介或标签…"
              className="flat-soft h-8 w-full rounded-full pl-8 pr-7 text-xs text-ink placeholder:text-ink-muted focus:border-border-strong"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => {
                  setSearchInput('');
                  setQuery('');
                }}
                className="absolute top-1/2 right-1.5 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted hover:text-ink"
              >
                <XIcon className="h-3 w-3" />
              </button>
            )}
          </label>
        </div>
      </section>

      {languages.length > 0 && (
        <div
          role="group"
          aria-label="编程语言筛选"
          className="flex flex-wrap items-center gap-4 text-xs"
        >
          <button
            type="button"
            aria-pressed={language === ''}
            onClick={() => setLanguage('')}
            className={
              language === ''
                ? 'border-b-2 border-accent pb-0.5 font-medium text-ink'
                : 'border-b-2 border-transparent pb-0.5 text-ink-muted hover:text-ink'
            }
          >
            全部语言
          </button>
          {languages.map((lang) => (
            <button
              key={lang}
              type="button"
              aria-pressed={language === lang}
              onClick={() => setLanguage(lang)}
              className={
                language === lang
                  ? 'inline-flex items-center gap-1.5 border-b-2 border-accent pb-0.5 font-medium text-ink'
                  : 'inline-flex items-center gap-1.5 border-b-2 border-transparent pb-0.5 text-ink-muted hover:text-ink'
              }
            >
              <span
                aria-hidden="true"
                data-lang={langSlug(lang)}
                className="lang-dot h-2 w-2 rounded-full"
              />
              {lang}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger-ink"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="divide-y divide-border border-t border-b border-border">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="space-y-2 py-5">
              <div className="h-4 w-1/3 animate-pulse rounded bg-surface-soft" />
              <div className="h-3 w-3/4 animate-pulse rounded bg-surface-soft" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="border-t border-b border-border py-14 text-center">
          <p className="text-sm text-ink-secondary">暂无匹配的 GitHub 热点仓库。</p>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setLanguage('');
                setSearchInput('');
                setQuery('');
              }}
              className="mt-4 inline-flex h-8 items-center rounded-full border border-border-strong bg-surface px-4 text-xs font-medium text-ink hover:border-ink"
            >
              清空筛选
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((repo) => (
            <article
              key={repo.id}
              className="flat-card flat-card-hover flex h-full flex-col rounded-xl p-5"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded border border-border font-mono text-[11px] tabular-nums text-ink-muted">
                    {String(repo.rank).padStart(2, '0')}
                  </span>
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
                    className="min-w-0 truncate text-[15px] transition-colors hover:text-accent"
                    title={repo.repoFullName}
                  >
                    <RepoName fullName={repo.repoFullName} />
                  </a>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {repo.starsDelta !== null && repo.starsDelta !== undefined && (
                    <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-accent-ink">
                      本周 +{numberFormatter.format(repo.starsDelta)} ★
                    </span>
                  )}
                  {repo.aiStatus === 'done' && (
                    <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-medium text-accent-ink">
                      AI 导读
                    </span>
                  )}
                  <SafeExternalLink
                    href={repo.repoUrl}
                    aria-label={`访问 GitHub：${repo.repoFullName}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
                  >
                    <ArrowUpRightIcon className="h-3.5 w-3.5" />
                  </SafeExternalLink>
                </div>
              </div>

              {(repo.summaryZh || repo.description) && (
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
                  className="mt-2.5 block text-[13.5px] leading-relaxed text-ink-secondary line-clamp-3"
                >
                  {repo.summaryZh ?? repo.description}
                </a>
              )}

              {repo.topics.length > 0 && (
                <div
                  translate="no"
                  className="mt-3 mb-4 text-[11.5px] text-ink-muted"
                >
                  {repo.topics.slice(0, 4).join(' · ')}
                </div>
              )}

              <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border pt-3 text-xs text-ink-muted">
                {repo.language && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                    <span
                      aria-hidden="true"
                      data-lang={langSlug(repo.language)}
                      className="lang-dot h-2 w-2 rounded-full"
                    />
                    {repo.language}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 font-medium tabular-nums text-ink-secondary">
                  <StarIcon className="h-3.5 w-3.5 text-ink-muted" />
                  {numberFormatter.format(repo.stars)}
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <GitForkIcon className="h-3.5 w-3.5" />
                  {numberFormatter.format(repo.forks)}
                </span>
                {repo.license && (
                  <span className="inline-flex items-center gap-1">
                    <ScaleIcon className="h-3.5 w-3.5" />
                    {repo.license}
                  </span>
                )}
                {repo.pushedAt && (
                  <span className="ml-auto inline-flex items-center gap-1 tabular-nums">
                    <ClockIcon className="h-3.5 w-3.5" />
                    {formatShanghaiShort(repo.pushedAt)}
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
