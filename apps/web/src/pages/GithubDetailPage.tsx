import type { GithubTrend } from '@hub/shared';
import { useEffect, useState } from 'react';
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ClockIcon,
  GitForkIcon,
  RotateCcwIcon,
  ScaleIcon,
  StarIcon,
} from '../components/Icons';
import { SafeExternalLink } from '../components/SafeExternalLink';
import {
  formatShanghaiFull,
  formatShanghaiShort,
  getGithubTrendById,
  reanalyzeAdminGithub,
} from '../lib/api';
import { navigate, withBase } from '../lib/router';

const numberFormatter = new Intl.NumberFormat('en-US');

interface GithubDetailPageProps {
  id: number;
  adminAuthenticated: boolean;
}

function langSlug(lang: string): string {
  const lower = lang.trim().toLowerCase();
  if (lower === 'c++') return 'cpp';
  return lower.replace(/[^a-z0-9]/g, '');
}

export function GithubDetailPage({
  id,
  adminAuthenticated,
}: GithubDetailPageProps) {
  const [item, setItem] = useState<GithubTrend | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setActionMsg(null);

    getGithubTrendById(id, controller.signal)
      .then((res) => setItem(res.item))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : '加载仓库详情失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [id]);

  const handleReanalyze = async () => {
    if (!item || reanalyzing) return;
    setReanalyzing(true);
    setActionMsg(null);
    try {
      const res = await reanalyzeAdminGithub(item.id, true);
      setItem(res.item);
      setActionMsg(
        res.item.aiStatus === 'done'
          ? '已完成重新解析并刷新导读。'
          : '已重置解析状态，可在工作台执行一轮 AI 加工。',
      );
    } catch (err: unknown) {
      setActionMsg(err instanceof Error ? err.message : '重新解析失败');
    } finally {
      setReanalyzing(false);
    }
  };

  const quickStartLines = (() => {
    const qs = item?.analysis?.quick_start;
    if (!qs) return [];
    if (Array.isArray(qs)) return qs;
    return qs
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  })();

  return (
    <div className="mx-auto max-w-[920px] px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a
          href={withBase('/github')}
          onClick={(e) => {
            e.preventDefault();
            navigate('/github');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeftIcon className="h-3.5 w-3.5" />
          返回开源雷达
        </a>

        {adminAuthenticated && item && (
          <button
            type="button"
            disabled={reanalyzing}
            onClick={() => {
              void handleReanalyze();
            }}
            className="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 text-[11.5px] font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
          >
            <RotateCcwIcon
              className={
                reanalyzing ? 'h-3 w-3 animate-spin' : 'h-3 w-3'
              }
            />
            <span>{reanalyzing ? '重置中…' : '重新解析'}</span>
          </button>
        )}
      </div>

      {actionMsg && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-border bg-accent-soft px-4 py-2.5 text-xs text-accent-ink"
        >
          {actionMsg}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger-ink"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-6 space-y-5 border-t border-border pt-7">
          <div className="h-8 w-2/3 animate-pulse rounded bg-surface-soft" />
          <div className="h-4 w-full animate-pulse rounded bg-surface-soft" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-surface-soft" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-surface-soft" />
        </div>
      ) : !item ? (
        <div className="mt-6 border-t border-border py-16 text-center">
          <h1 className="text-base font-semibold text-ink">未找到该仓库记录</h1>
          <p className="mt-2 text-sm text-ink-muted">
            该条目可能已不在快照数据库中。
          </p>
          <button
            type="button"
            onClick={() => navigate('/github')}
            className="mt-5 inline-flex h-9 items-center rounded-full border border-border-strong bg-surface px-5 text-xs font-medium text-ink hover:border-ink"
          >
            返回开源雷达
          </button>
        </div>
      ) : (
        <article className="mt-6 border-t border-border pt-7">
          {/* Header */}
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span className="font-mono tabular-nums">
                  {item.batchDate} · #{String(item.rank).padStart(2, '0')}
                </span>
                <span className="rounded bg-surface-soft px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                  {item.category === 'rising' ? '近期爆火' : '本周新项目'}
                  {item.category === 'rising' &&
                  item.starsDelta !== null &&
                  item.starsDelta !== undefined
                    ? ` · 本周 +${numberFormatter.format(item.starsDelta)} ★`
                    : ''}
                </span>
                {item.aiStatus === 'done' && (
                  <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent-ink">
                    AI 导读已就绪
                  </span>
                )}
              </div>

              <h1
                translate="no"
                className="mt-2.5 break-words text-2xl font-bold tracking-tight text-ink sm:text-[30px]"
              >
                {item.repoFullName}
              </h1>

              <p className="mt-3 max-w-[68ch] text-[15.5px] leading-relaxed text-ink-secondary">
                {item.summaryZh ?? item.description ?? '暂无项目简介。'}
              </p>

              {item.summaryZh && item.description && (
                <p
                  translate="no"
                  className="mt-2 max-w-[68ch] text-xs leading-relaxed text-ink-muted"
                >
                  {item.description}
                </p>
              )}
            </div>

            <SafeExternalLink
              href={item.repoUrl}
              className="inline-flex h-9.5 shrink-0 items-center justify-center gap-1.5 rounded-full bg-btn-primary-bg px-4.5 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover"
            >
              <span>去 GitHub 原仓库</span>
              <ArrowUpRightIcon className="h-3.5 w-3.5" />
            </SafeExternalLink>
          </div>

          {/* Metadata strip */}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-border py-3 text-xs text-ink-secondary">
            {item.language && (
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <span
                  aria-hidden="true"
                  data-lang={langSlug(item.language)}
                  className="lang-dot h-2 w-2 rounded-full"
                />
                {item.language}
              </span>
            )}
            <span className="inline-flex items-center gap-1 tabular-nums">
              <StarIcon className="h-3.5 w-3.5 text-ink-muted" />
              {numberFormatter.format(item.stars)} Stars
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <GitForkIcon className="h-3.5 w-3.5 text-ink-muted" />
              {numberFormatter.format(item.forks)} Forks
            </span>
            {item.license && (
              <span className="inline-flex items-center gap-1">
                <ScaleIcon className="h-3.5 w-3.5 text-ink-muted" />
                {item.license}
              </span>
            )}
            {item.pushedAt && (
              <span className="inline-flex items-center gap-1 tabular-nums text-ink-muted">
                <ClockIcon className="h-3.5 w-3.5" />
                最近提交 {formatShanghaiShort(item.pushedAt)}
              </span>
            )}
          </div>

          {/* AI structured sections or graceful fallback */}
          {item.aiStatus === 'done' && item.analysis ? (
            <div className="mt-8 space-y-9">
              {item.worthReason && (
                <section>
                  <h2 className="text-sm font-semibold text-ink">值不值得看</h2>
                  <p className="mt-2.5 max-w-[70ch] text-[14.5px] leading-[1.85] text-ink-secondary">
                    {item.worthReason}
                  </p>
                </section>
              )}

              {item.analysis.highlights.length > 0 && (
                <section className="border-t border-border pt-7">
                  <h2 className="text-sm font-semibold text-ink">核心亮点</h2>
                  <ul className="mt-3 space-y-2.5">
                    {item.analysis.highlights.map((point, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-[14px] leading-relaxed text-ink-secondary"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {item.analysis.tech_stack.length > 0 && (
                <section className="border-t border-border pt-7">
                  <h2 className="text-sm font-semibold text-ink">技术栈</h2>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.analysis.tech_stack.map((tech, idx) => (
                      <span
                        key={idx}
                        translate="no"
                        className="flat-soft rounded-full px-3 py-1 text-xs font-medium text-ink-secondary"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </section>
              )}

              {item.analysis.structure_guide.length > 0 && (
                <section className="border-t border-border pt-7">
                  <h2 className="text-sm font-semibold text-ink">目录结构导读</h2>
                  <ul className="mt-3 divide-y divide-border border-y border-border">
                    {item.analysis.structure_guide.map((entry, idx) => (
                      <li
                        key={idx}
                        className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-baseline sm:gap-4"
                      >
                        <code
                          translate="no"
                          className="shrink-0 font-mono text-xs font-medium text-ink sm:w-52"
                        >
                          {entry.path}
                        </code>
                        <span className="text-[13.5px] leading-relaxed text-ink-secondary">
                          {entry.desc}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {quickStartLines.length > 0 && (
                <section className="border-t border-border pt-7">
                  <h2 className="text-sm font-semibold text-ink">快速上手</h2>
                  <div className="flat-soft mt-3 overflow-x-auto rounded-xl px-4 py-3 font-mono text-xs leading-relaxed text-ink">
                    {quickStartLines.map((line, idx) => (
                      <div key={idx}>{line}</div>
                    ))}
                  </div>
                </section>
              )}

              {item.analysis.limitations && (
                <section className="border-t border-border pt-7">
                  <h2 className="text-sm font-semibold text-ink">局限与提示</h2>
                  <p className="mt-2.5 max-w-[70ch] text-[13.5px] leading-relaxed text-ink-muted">
                    {item.analysis.limitations}
                  </p>
                </section>
              )}

              <footer className="border-t border-border pt-5 text-xs tabular-nums text-ink-muted">
                基于 README 与浅层目录 AI 整理 ·{' '}
                {formatShanghaiFull(item.aiAnalyzedAt)}
              </footer>
            </div>
          ) : (
            <section className="mt-8 space-y-4">
              <div className="flat-soft rounded-xl px-4 py-3.5 text-sm leading-relaxed text-ink-secondary">
                {item.aiStatus === 'failed'
                  ? '该仓库的 AI 预解析暂时失败，当前展示原生简介与元数据。你可以直接前往 GitHub 查看完整 README。'
                  : '该仓库正在等待后台异步 AI 预解析，当前展示原生简介与元数据。'}
              </div>

              {item.topics.length > 0 && (
                <div translate="no" className="flex flex-wrap gap-2">
                  {item.topics.map((topic) => (
                    <span
                      key={topic}
                      className="rounded-full border border-border px-2.5 py-0.5 text-xs text-ink-muted"
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}
        </article>
      )}
    </div>
  );
}
