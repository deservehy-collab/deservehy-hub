import type { MetaResponse, Project } from '@hub/shared';
import { useEffect, useState } from 'react';
import { ArrowUpRightIcon, LayersIcon } from '../components/Icons';
import { SafeExternalLink } from '../components/SafeExternalLink';
import { formatShanghaiFull, getProjects } from '../lib/api';
import { SEASON_META, useTheme } from '../lib/theme';

const STACK_GROUPS = [
  {
    label: '前端与界面',
    items: ['React 19', 'TypeScript', 'Vite 8', 'Tailwind CSS v4'],
  },
  {
    label: '服务与存储',
    items: ['Node.js', 'Hono v5', 'Drizzle ORM', 'SQLite', 'Zod v4'],
  },
];

interface AboutPageProps {
  meta: MetaResponse | null;
}

export function AboutPage({ meta }: AboutPageProps) {
  const { season } = useTheme();
  const seasonInfo = SEASON_META[season];
  const [projects, setProjects] = useState<Project[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    getProjects(controller.signal)
      .then((res) => setProjects(res.items))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="mx-auto max-w-[1140px] px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_260px] lg:gap-12">
        <div className="min-w-0 space-y-8">
          <section className="grid grid-cols-1 items-center gap-6 pb-4 sm:grid-cols-[minmax(0,1fr)_220px]">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[30px]">
                关于我
              </h1>
              <p className="mt-3 max-w-[58ch] text-[15px] leading-[1.85] text-ink-secondary">
                我是{' '}
                <span translate="no" className="font-semibold text-ink">
                  deservehy
                </span>
                ，喜欢折腾全栈工具与 AI 工作流。这个小站用来存放自己正在做的小项目，也顺手把每天值得看的国内外资讯与开源仓库整理在一起。
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <SafeExternalLink
                  href="https://github.com/deservehy-collab"
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-border-strong bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-ink"
                >
                  GitHub
                  <ArrowUpRightIcon className="h-3.5 w-3.5 text-ink-muted" />
                </SafeExternalLink>
                <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-accent"
                  />
                  {seasonInfo.phenology}
                </span>
              </div>
            </div>

            <div className="flex justify-center sm:justify-end">
              <img
                src={seasonInfo.image}
                alt=""
                width={220}
                height={160}
                className="hero-season-art max-h-[150px] w-full max-w-[220px] select-none object-contain"
              />
            </div>
          </section>

          {projects.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">个人项目</h2>
                <span className="text-xs tabular-nums text-ink-muted">
                  {projects.length} 项
                </span>
              </div>
              <ul className="divide-y divide-border border-y border-border">
                {projects.map((project) => (
                  <li key={project.id} className="py-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[15.5px] font-semibold text-ink">
                          <SafeExternalLink
                            href={project.repoUrl ?? project.demoUrl}
                            className="transition-colors hover:text-accent"
                          >
                            {project.title}
                          </SafeExternalLink>
                        </h3>
                        <p className="mt-1 text-[13.5px] font-medium text-ink-secondary">
                          {project.tagline}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {project.repoUrl && (
                          <SafeExternalLink
                            href={project.repoUrl}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-border-strong bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-ink"
                          >
                            项目链接
                            <ArrowUpRightIcon className="h-3.5 w-3.5 text-ink-muted" />
                          </SafeExternalLink>
                        )}
                        {project.demoUrl && (
                          <SafeExternalLink
                            href={project.demoUrl}
                            className="inline-flex h-7.5 items-center gap-1 rounded-full border border-border bg-surface-soft px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
                          >
                            演示
                            <ArrowUpRightIcon className="h-3.5 w-3.5 text-ink-muted" />
                          </SafeExternalLink>
                        )}
                      </div>
                    </div>

                    <p className="mt-2 max-w-[64ch] text-[13.5px] leading-[1.75] text-ink-secondary">
                      {project.description}
                    </p>

                    {project.repoUrl && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-ink-muted">项目链接：</span>
                        <SafeExternalLink
                          href={project.repoUrl}
                          className="break-all font-mono text-accent underline-offset-4 transition-colors hover:underline"
                        >
                          {project.repoUrl}
                        </SafeExternalLink>
                      </div>
                    )}

                    {project.techStack.length > 0 && (
                      <div
                        translate="no"
                        className="mt-3 flex flex-wrap gap-1.5"
                      >
                        {project.techStack.map((tech) => (
                          <span
                            key={tech}
                            className="rounded-full bg-surface-soft px-2.5 py-0.5 text-[11px] text-ink-muted"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-8">
          <section>
            <div className="flex items-center gap-1.5 pb-3 text-xs font-semibold text-ink">
              <LayersIcon className="h-3.5 w-3.5 text-accent" />
              常用技术栈
            </div>

            <div className="space-y-4 border-t border-border pt-4">
              {STACK_GROUPS.map((group) => (
                <div key={group.label}>
                  <div className="text-[11px] font-medium text-ink-muted">
                    {group.label}
                  </div>
                  <div
                    translate="no"
                    className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary"
                  >
                    {group.items.join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="pb-3 text-xs font-semibold text-ink">同步状态</h2>
            <dl className="divide-y divide-border border-t border-b border-border text-xs">
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-ink-muted">新闻同步</dt>
                <dd className="font-mono tabular-nums text-ink-secondary">
                  {formatShanghaiFull(meta?.lastNewsSyncAt)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-ink-muted">GitHub 快照</dt>
                <dd className="font-mono tabular-nums text-ink-secondary">
                  {formatShanghaiFull(meta?.lastGithubSyncAt)}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
