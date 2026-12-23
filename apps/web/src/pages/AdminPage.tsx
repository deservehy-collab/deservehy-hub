import type {
  AdminAiStatusResponse,
  MetaResponse,
  Project,
  Source,
  SyncJobName,
  SyncRun,
} from '@hub/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  LogOutIcon,
  RotateCcwIcon,
  ShieldCheckIcon,
} from '../components/Icons';
import {
  createAdminProject,
  deleteAdminProject,
  formatShanghaiFull,
  getAdminAiStatus,
  getAdminProjects,
  getAdminSources,
  getAdminSyncRuns,
  loginAdmin,
  retryAdminAiFailed,
  triggerAdminSync,
  updateAdminProject,
  updateAdminSource,
} from '../lib/api';
import { navigate } from '../lib/router';

interface AdminPageProps {
  meta: MetaResponse | null;
  authenticated: boolean;
  configured: boolean;
  sessionLoading: boolean;
  onLoginSuccess: () => void;
  onLogout: () => Promise<void>;
  onRefreshMeta: () => Promise<void>;
}

const STATUS_LABEL: Record<SyncRun['status'], string> = {
  running: '运行中',
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};

const STATUS_DOT_CLASS: Record<SyncRun['status'], string> = {
  running: 'bg-accent',
  success: 'bg-status-ok',
  partial: 'bg-status-warn',
  failed: 'bg-status-err',
};

const JOB_LABEL: Record<SyncJobName, string> = {
  news: '新闻资讯',
  github: 'GitHub 热点',
  ai: 'AI 加工',
};

const TRANSLATE_PROVIDER_LABEL: Record<string, string> = {
  baidu: '百度翻译',
  llm: 'GLM',
  none: '未配置',
};

function formatRunMeta(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const parts: string[] = [];
    if (parsed.rateLimitRemaining !== undefined) {
      parts.push(`剩余额度 ${String(parsed.rateLimitRemaining)}`);
    }
    if (parsed.skipped === true) {
      parts.push(typeof parsed.reason === 'string' ? parsed.reason : '已跳过');
    } else {
      if (typeof parsed.successCount === 'number') {
        parts.push(`成功 ${parsed.successCount}`);
      }
      if (typeof parsed.reusedCount === 'number' && parsed.reusedCount > 0) {
        parts.push(`复用 ${parsed.reusedCount}`);
      }
      if (typeof parsed.failedCount === 'number' && parsed.failedCount > 0) {
        parts.push(`失败 ${parsed.failedCount}`);
      }
    }
    if (
      typeof parsed.translateProvider === 'string' &&
      parsed.translateProvider !== 'none'
    ) {
      parts.push(
        `翻译:${TRANSLATE_PROVIDER_LABEL[parsed.translateProvider] ?? parsed.translateProvider}`,
      );
    }
    if (typeof parsed.model === 'string' && parsed.model) {
      parts.push(parsed.model);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  } catch {
    return null;
  }
}

const ADAPTER_LABEL: Record<string, string> = {
  rss: 'RSS',
  hn_algolia: 'HN API',
  tianapi: 'TianAPI',
};

interface ProjectFormState {
  slug: string;
  title: string;
  tagline: string;
  description: string;
  techStackText: string;
  repoUrl: string;
  demoUrl: string;
  sortOrder: string;
  isVisible: boolean;
}

const EMPTY_PROJECT_FORM: ProjectFormState = {
  slug: '',
  title: '',
  tagline: '',
  description: '',
  techStackText: '',
  repoUrl: '',
  demoUrl: '',
  sortOrder: '0',
  isVisible: true,
};

function projectToForm(project: Project): ProjectFormState {
  return {
    slug: project.slug,
    title: project.title,
    tagline: project.tagline,
    description: project.description,
    techStackText: project.techStack.join(', '),
    repoUrl: project.repoUrl ?? '',
    demoUrl: project.demoUrl ?? '',
    sortOrder: String(project.sortOrder),
    isVisible: project.isVisible,
  };
}

export function AdminPage({
  meta,
  authenticated,
  configured,
  sessionLoading,
  onLoginSuccess,
  onLogout,
  onRefreshMeta,
}: AdminPageProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [runs, setRuns] = useState<SyncRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runsError, setRunsError] = useState<string | null>(null);

  const [sources, setSources] = useState<Source[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState<string | null>(null);
  const [updatingSourceId, setUpdatingSourceId] = useState<number | null>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectFormMode, setProjectFormMode] = useState<
    'closed' | 'create' | 'edit'
  >('closed');
  const [editingProjectId, setEditingProjectId] = useState<number | null>(null);
  const [projectForm, setProjectForm] =
    useState<ProjectFormState>(EMPTY_PROJECT_FORM);
  const [projectSaving, setProjectSaving] = useState(false);
  const [projectFormError, setProjectFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busyProjectId, setBusyProjectId] = useState<number | null>(null);

  const [aiStatus, setAiStatus] = useState<AdminAiStatusResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [retryingAi, setRetryingAi] = useState(false);

  const [activeTab, setActiveTab] = useState<
    'overview' | 'sources' | 'logs' | 'projects'
  >('overview');
  const [logFilter, setLogFilter] = useState<'all' | SyncJobName>('all');

  const [syncingJob, setSyncingJob] = useState<SyncJobName | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  const loadRuns = useCallback(async (signal?: AbortSignal) => {
    setRunsLoading(true);
    setRunsError(null);
    try {
      const res = await getAdminSyncRuns(signal);
      setRuns(res.runs);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setRunsError(err instanceof Error ? err.message : '加载同步日志失败');
    } finally {
      if (!signal?.aborted) {
        setRunsLoading(false);
      }
    }
  }, []);

  const loadSources = useCallback(async (signal?: AbortSignal) => {
    setSourcesLoading(true);
    setSourcesError(null);
    try {
      const res = await getAdminSources(signal);
      setSources(res.items);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSourcesError(err instanceof Error ? err.message : '加载信源列表失败');
    } finally {
      if (!signal?.aborted) {
        setSourcesLoading(false);
      }
    }
  }, []);

  const loadProjects = useCallback(async (signal?: AbortSignal) => {
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const res = await getAdminProjects(signal);
      setProjects(res.items);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setProjectsError(err instanceof Error ? err.message : '加载项目列表失败');
    } finally {
      if (!signal?.aborted) {
        setProjectsLoading(false);
      }
    }
  }, []);

  const loadAiStatus = useCallback(async (signal?: AbortSignal) => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await getAdminAiStatus(signal);
      setAiStatus(res);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setAiError(err instanceof Error ? err.message : '加载 AI 状态失败');
    } finally {
      if (!signal?.aborted) {
        setAiLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!authenticated) {
      setRuns([]);
      setSources([]);
      setProjects([]);
      setAiStatus(null);
      setProjectFormMode('closed');
      setEditingProjectId(null);
      setConfirmDeleteId(null);
      return;
    }
    const controller = new AbortController();
    void Promise.all([
      loadRuns(controller.signal),
      loadSources(controller.signal),
      loadProjects(controller.signal),
      loadAiStatus(controller.signal),
    ]);
    return () => controller.abort();
  }, [authenticated, loadRuns, loadSources, loadProjects, loadAiStatus]);

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!configured) return;
    if (!password.trim()) {
      setLoginError('请输入管理员密码');
      return;
    }
    setLoggingIn(true);
    setLoginError(null);
    try {
      await loginAdmin(password);
      setPassword('');
      onLoginSuccess();
    } catch (err: unknown) {
      setLoginError(
        err instanceof Error ? err.message : '登录失败，请稍后重试',
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleTriggerSync = async (job: SyncJobName) => {
    setSyncingJob(job);
    setSyncFeedback(null);
    const label = JOB_LABEL[job];
    try {
      const res = await triggerAdminSync(job);
      const { run } = res;
      const secs =
        run.durationMs !== null
          ? `${(run.durationMs / 1000).toFixed(1)}s`
          : '—';
      const metaText = formatRunMeta(run.metaJson);
      setSyncFeedback({
        kind: run.status === 'failed' ? 'err' : 'ok',
        text: `${label}完成（${STATUS_LABEL[run.status]}）：处理 ${run.fetchedCount} 条，写入 ${run.savedCount} 条，耗时 ${secs}${metaText ? ` · ${metaText}` : ''}`,
      });
      await Promise.all([
        onRefreshMeta(),
        loadRuns(),
        loadSources(),
        loadAiStatus(),
      ]);
    } catch (err: unknown) {
      setSyncFeedback({
        kind: 'err',
        text:
          err instanceof Error
            ? `${label}失败：${err.message}`
            : `${label}失败`,
      });
    } finally {
      setSyncingJob(null);
    }
  };

  const handleRetryAiFailed = async () => {
    setRetryingAi(true);
    setAiError(null);
    try {
      const res = await retryAdminAiFailed({ target: 'all' });
      setSyncFeedback({
        kind: 'ok',
        text: `已重置失败任务：GitHub ${res.resetGithub} 条，新闻 ${res.resetNews} 条`,
      });
      await loadAiStatus();
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : '重置失败项出错');
    } finally {
      setRetryingAi(false);
    }
  };

  const handleToggleSource = async (src: Source) => {
    setUpdatingSourceId(src.id);
    setSourcesError(null);
    try {
      const res = await updateAdminSource(src.id, {
        isEnabled: !src.isEnabled,
      });
      setSources((prev) =>
        prev.map((item) => (item.id === src.id ? res.item : item)),
      );
      await onRefreshMeta();
    } catch (err: unknown) {
      setSourcesError(err instanceof Error ? err.message : '更新信源状态失败');
    } finally {
      setUpdatingSourceId(null);
    }
  };

  const handleClearSourceError = async (src: Source) => {
    setUpdatingSourceId(src.id);
    setSourcesError(null);
    try {
      const res = await updateAdminSource(src.id, { clearError: true });
      setSources((prev) =>
        prev.map((item) => (item.id === src.id ? res.item : item)),
      );
      await onRefreshMeta();
    } catch (err: unknown) {
      setSourcesError(err instanceof Error ? err.message : '清除错误失败');
    } finally {
      setUpdatingSourceId(null);
    }
  };

  const openCreateProject = () => {
    setProjectForm(EMPTY_PROJECT_FORM);
    setEditingProjectId(null);
    setProjectFormError(null);
    setConfirmDeleteId(null);
    setProjectFormMode('create');
  };

  const openEditProject = (project: Project) => {
    setProjectForm(projectToForm(project));
    setEditingProjectId(project.id);
    setProjectFormError(null);
    setConfirmDeleteId(null);
    setProjectFormMode('edit');
  };

  const closeProjectForm = () => {
    setProjectFormMode('closed');
    setEditingProjectId(null);
    setProjectFormError(null);
  };

  const handleSaveProject = async (e: FormEvent) => {
    e.preventDefault();
    const parsedSort = Number.parseInt(projectForm.sortOrder.trim() || '0', 10);
    if (!Number.isFinite(parsedSort)) {
      setProjectFormError('排序值须为整数');
      return;
    }

    const techStack = projectForm.techStackText
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean);

    const payload = {
      slug: projectForm.slug.trim(),
      title: projectForm.title.trim(),
      tagline: projectForm.tagline.trim(),
      description: projectForm.description.trim(),
      techStack,
      repoUrl: projectForm.repoUrl.trim() || null,
      demoUrl: projectForm.demoUrl.trim() || null,
      sortOrder: parsedSort,
      isVisible: projectForm.isVisible,
    };

    setProjectSaving(true);
    setProjectFormError(null);
    try {
      if (projectFormMode === 'edit' && editingProjectId !== null) {
        await updateAdminProject(editingProjectId, payload);
      } else {
        await createAdminProject(payload);
      }
      await loadProjects();
      closeProjectForm();
    } catch (err: unknown) {
      setProjectFormError(
        err instanceof Error ? err.message : '保存项目失败，请检查输入',
      );
    } finally {
      setProjectSaving(false);
    }
  };

  const handleToggleProjectVisibility = async (project: Project) => {
    setBusyProjectId(project.id);
    setProjectsError(null);
    try {
      await updateAdminProject(project.id, { isVisible: !project.isVisible });
      await loadProjects();
    } catch (err: unknown) {
      setProjectsError(
        err instanceof Error ? err.message : '更新项目可见性失败',
      );
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleDeleteProject = async (projectId: number) => {
    setBusyProjectId(projectId);
    setProjectsError(null);
    try {
      await deleteAdminProject(projectId);
      setConfirmDeleteId(null);
      if (editingProjectId === projectId) {
        closeProjectForm();
      }
      await loadProjects();
    } catch (err: unknown) {
      setProjectsError(err instanceof Error ? err.message : '删除项目失败');
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleLogoutClick = async () => {
    await onLogout();
    navigate('/');
  };

  if (sessionLoading) {
    return (
      <section className="mx-auto max-w-[1140px] px-5 py-20 sm:px-8 lg:px-10">
        <div className="mx-auto h-48 max-w-[400px] animate-pulse rounded-2xl bg-surface-soft" />
      </section>
    );
  }

  if (!authenticated) {
    return (
      <section className="mx-auto max-w-[1140px] px-5 py-16 sm:px-8 sm:py-24 lg:px-10">
        <div className="flat-card mx-auto max-w-[400px] rounded-2xl p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
              <LockIcon className="h-4 w-4" />
            </span>
            <div>
              <h1 className="text-lg font-semibold text-ink">站长工作台</h1>
              <p className="text-xs text-ink-muted">
                请输入管理员密码以解锁同步、信源与项目管理
              </p>
            </div>
          </div>

          {!configured ? (
            <div className="mt-6 rounded-xl border border-danger-border bg-danger-bg px-3.5 py-3 text-xs leading-relaxed text-danger-ink">
              暂未启用管理员登录：请在项目根目录{' '}
              <code className="rounded bg-surface/60 px-1 py-0.5 font-mono text-[11px]">
                .env
              </code>{' '}
              中配置{' '}
              <code className="rounded bg-surface/60 px-1 py-0.5 font-mono text-[11px]">
                ADMIN_TOKEN
              </code>{' '}
              后重启服务。
            </div>
          ) : (
            <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="admin-page-password"
                  className="mb-1.5 block text-xs font-medium text-ink-secondary"
                >
                  管理密码
                </label>
                <div className="relative">
                  <input
                    id="admin-page-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loggingIn}
                    placeholder="请输入密码"
                    className="h-10 w-full rounded-xl border border-border-strong bg-surface-soft pl-3.5 pr-10 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    className="absolute top-1/2 right-2.5 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted transition-colors hover:text-ink"
                  >
                    {showPassword ? (
                      <EyeOffIcon className="h-4 w-4" />
                    ) : (
                      <EyeIcon className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {loginError && (
                <p
                  role="alert"
                  className="rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-ink"
                >
                  {loginError}
                </p>
              )}

              <button
                type="submit"
                disabled={loggingIn}
                className="inline-flex h-10 w-full items-center justify-center rounded-full bg-btn-primary-bg px-5 text-sm font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover disabled:opacity-60"
              >
                {loggingIn ? '验证中…' : '登录工作台'}
              </button>
            </form>
          )}
        </div>
      </section>
    );
  }

  const enabledSourceCount = sources.filter((s) => s.isEnabled).length;
  const visibleProjectCount = projects.filter((p) => p.isVisible).length;
  const ghTotalCount = aiStatus
    ? aiStatus.github.pending +
      aiStatus.github.processing +
      aiStatus.github.done +
      aiStatus.github.failed +
      aiStatus.github.skipped
    : 0;
  const newsTotalCount = aiStatus
    ? aiStatus.news.pending +
      aiStatus.news.processing +
      aiStatus.news.done +
      aiStatus.news.failed +
      aiStatus.news.skipped
    : 0;
  const totalAiFailed =
    (aiStatus?.github.failed ?? 0) + (aiStatus?.news.failed ?? 0);
  const filteredRuns =
    logFilter === 'all' ? runs : runs.filter((r) => r.jobName === logFilter);

  const NAV_ITEMS: Array<{
    id: 'overview' | 'sources' | 'logs' | 'projects';
    label: string;
    meta?: string;
  }> = [
    { id: 'overview', label: '概览与同步' },
    {
      id: 'sources',
      label: '信源管理',
      meta: sources.length > 0 ? `${enabledSourceCount}/${sources.length}` : undefined,
    },
    {
      id: 'logs',
      label: '同步日志',
      meta: runs.length > 0 ? String(runs.length) : undefined,
    },
    {
      id: 'projects',
      label: '个人项目',
      meta: projects.length > 0 ? `${visibleProjectCount}/${projects.length}` : undefined,
    },
  ];

  return (
    <section className="mx-auto max-w-[1140px] px-5 pt-10 pb-12 sm:px-8 sm:pt-12 lg:px-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <div className="inline-flex items-center gap-2">
            <ShieldCheckIcon className="h-5 w-5 text-accent" />
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              站长工作台
            </h1>
          </div>
          <p className="mt-1.5 text-sm text-ink-secondary">
            统一管理数据抓取、AI 解析与翻译任务、新闻信源、日志与个人项目。
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void handleLogoutClick();
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-surface/80 px-4 text-xs font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink"
        >
          <LogOutIcon className="h-3.5 w-3.5" />
          <span>退出登录</span>
        </button>
      </div>

      {/* Feedback banner (shown across tabs right below header) */}
      {syncFeedback && (
        <div
          role={syncFeedback.kind === 'err' ? 'alert' : 'status'}
          className={
            syncFeedback.kind === 'err'
              ? 'mt-5 rounded-xl border border-danger-border bg-danger-bg px-4 py-2.5 text-xs text-danger-ink'
              : 'mt-5 rounded-xl border border-border bg-accent-soft px-4 py-2.5 text-xs text-accent-ink'
          }
        >
          {syncFeedback.text}
        </div>
      )}

      {/* Structured Workspace Layout: Sidebar Tabs (lg+) / Top Pill Bar (mobile) + Single-Focus Panel */}
      <div className="mt-7 grid grid-cols-1 gap-7 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
        {/* Navigation */}
        <aside className="min-w-0">
          <nav
            aria-label="工作台分区"
            className="flex gap-1.5 overflow-x-auto pb-1 lg:sticky lg:top-20 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={
                    active
                      ? 'inline-flex shrink-0 items-center justify-between gap-3 rounded-xl bg-accent-soft px-3.5 py-2.5 text-left text-[13.5px] font-medium whitespace-nowrap text-accent-ink transition-colors'
                      : 'inline-flex shrink-0 items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-[13.5px] font-normal whitespace-nowrap text-ink-secondary transition-colors hover:bg-surface-soft hover:text-ink'
                  }
                >
                  <span>{item.label}</span>
                  {item.meta && (
                    <span
                      className={
                        active
                          ? 'font-mono text-[11px] tabular-nums text-accent-ink/80'
                          : 'font-mono text-[11px] tabular-nums text-ink-muted'
                      }
                    >
                      {item.meta}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Panel */}
        <div className="min-w-0">
          {/* 1. Overview & Sync */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* KPI Strip (4 uniform cards) */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="flat-card rounded-2xl px-4 py-4">
                  <div className="text-xs text-ink-muted">启用信源</div>
                  <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
                    {enabledSourceCount}
                    <span className="ml-1 text-xs font-normal text-ink-muted">
                      / {sources.length}
                    </span>
                  </div>
                </div>

                <div className="flat-card rounded-2xl px-4 py-4">
                  <div className="text-xs text-ink-muted">GitHub AI 导读</div>
                  <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
                    {aiStatus ? aiStatus.github.done : '—'}
                    <span className="ml-1 text-xs font-normal text-ink-muted">
                      / {aiStatus ? ghTotalCount : '—'}
                    </span>
                  </div>
                </div>

                <div className="flat-card rounded-2xl px-4 py-4">
                  <div className="text-xs text-ink-muted">新闻双语缓存</div>
                  <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
                    {aiStatus ? aiStatus.news.done : '—'}
                    <span className="ml-1 text-xs font-normal text-ink-muted">
                      / {aiStatus ? newsTotalCount : '—'}
                    </span>
                  </div>
                </div>

                <div className="flat-card rounded-2xl px-4 py-4">
                  <div className="text-xs text-ink-muted">展示中项目</div>
                  <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
                    {visibleProjectCount}
                    <span className="ml-1 text-xs font-normal text-ink-muted">
                      / {projects.length}
                    </span>
                  </div>
                </div>
              </div>

              {/* Unified Task Rows */}
              <div className="flat-card divide-y divide-border overflow-hidden rounded-2xl">
                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-[14.5px] font-semibold text-ink">
                        新闻资讯抓取
                      </h2>
                      <span className="text-xs tabular-nums text-ink-muted">
                        上次：{formatShanghaiFull(meta?.lastNewsSyncAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      拉取已启用的国内与国外信源（RSS、HN Algolia、天聚数行），自动去重入库。
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={syncingJob !== null}
                    onClick={() => {
                      void handleTriggerSync('news');
                    }}
                    className="inline-flex h-8.5 w-fit shrink-0 items-center gap-1.5 rounded-full bg-btn-primary-bg px-4 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover disabled:opacity-60"
                  >
                    <RotateCcwIcon
                      className={
                        syncingJob === 'news'
                          ? 'h-3.5 w-3.5 animate-spin'
                          : 'h-3.5 w-3.5'
                      }
                    />
                    <span>{syncingJob === 'news' ? '同步中…' : '立即同步'}</span>
                  </button>
                </div>

                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-[14.5px] font-semibold text-ink">
                        GitHub 热点抓取
                      </h2>
                      <span className="text-xs tabular-nums text-ink-muted">
                        上次：{formatShanghaiFull(meta?.lastGithubSyncAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      抓取近 7 天创建的高 Star 开源仓库，过滤无简介项后更新快照。
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={syncingJob !== null}
                    onClick={() => {
                      void handleTriggerSync('github');
                    }}
                    className="inline-flex h-8.5 w-fit shrink-0 items-center gap-1.5 rounded-full bg-btn-primary-bg px-4 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover disabled:opacity-60"
                  >
                    <RotateCcwIcon
                      className={
                        syncingJob === 'github'
                          ? 'h-3.5 w-3.5 animate-spin'
                          : 'h-3.5 w-3.5'
                      }
                    />
                    <span>{syncingJob === 'github' ? '同步中…' : '立即同步'}</span>
                  </button>
                </div>

                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[14.5px] font-semibold text-ink">
                        AI 解析与翻译
                      </h2>
                      {aiStatus && (
                        <span
                          className={
                            aiStatus.configured
                              ? 'rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-ink'
                              : 'rounded-full bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink-muted'
                          }
                        >
                          {aiStatus.configured
                            ? `主：${aiStatus.model}`
                            : '未配置 Key'}
                        </span>
                      )}
                      {aiStatus?.fallbackConfigured && aiStatus.fallbackModel && (
                        <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                          兜底：{aiStatus.fallbackModel}
                        </span>
                      )}
                      {aiStatus?.translateProvider && (
                        <span
                          className={
                            aiStatus.translateProvider !== 'none'
                              ? 'rounded-full bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink-secondary'
                              : 'rounded-full bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink-muted'
                          }
                        >
                          翻译：
                          {TRANSLATE_PROVIDER_LABEL[aiStatus.translateProvider] ??
                            aiStatus.translateProvider}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      AI 模型仅用于解析 GitHub 热点导读；新闻双语翻译独立走百度翻译（前端按需即翻即缓存）。
                    </p>
                    {aiStatus && (
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] tabular-nums text-ink-muted">
                        <span>
                          GitHub 待处理 {aiStatus.github.pending} · 失败{' '}
                          <span
                            className={
                              aiStatus.github.failed > 0
                                ? 'text-danger-ink'
                                : undefined
                            }
                          >
                            {aiStatus.github.failed}
                          </span>
                        </span>
                        <span>
                          新闻 待处理 {aiStatus.news.pending} · 失败{' '}
                          <span
                            className={
                              aiStatus.news.failed > 0
                                ? 'text-danger-ink'
                                : undefined
                            }
                          >
                            {aiStatus.news.failed}
                          </span>
                        </span>
                      </div>
                    )}
                    {aiError && (
                      <p role="alert" className="mt-2 text-xs text-danger-ink">
                        {aiError}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {totalAiFailed > 0 && (
                      <button
                        type="button"
                        disabled={retryingAi || syncingJob !== null}
                        onClick={() => {
                          void handleRetryAiFailed();
                        }}
                        className="inline-flex h-8.5 items-center rounded-full border border-border-strong bg-surface px-3.5 text-xs font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
                      >
                        {retryingAi ? '重置中…' : '重试失败项'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={syncingJob !== null || aiLoading}
                      onClick={() => {
                        void handleTriggerSync('ai');
                      }}
                      className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-btn-primary-bg px-4 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover disabled:opacity-60"
                    >
                      <RotateCcwIcon
                        className={
                          syncingJob === 'ai'
                            ? 'h-3.5 w-3.5 animate-spin'
                            : 'h-3.5 w-3.5'
                        }
                      />
                      <span>{syncingJob === 'ai' ? '加工中…' : '执行一轮'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Recent AI Failures (only shown when non-empty) */}
              {aiStatus && aiStatus.recentFailures.length > 0 && (
                <div>
                  <div className="flex items-center justify-between pb-2.5">
                    <h3 className="text-xs font-semibold text-ink">
                      近期 AI 失败记录
                    </h3>
                    <span className="text-[11.5px] tabular-nums text-danger-ink">
                      {aiStatus.recentFailures.length} 项
                    </span>
                  </div>
                  <div className="flat-card divide-y divide-border overflow-hidden rounded-2xl">
                    {aiStatus.recentFailures.map((fail) => (
                      <div
                        key={`${fail.type}-${fail.id}`}
                        className="flex flex-col gap-1 px-5 py-3 text-xs sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                      >
                        <span className="truncate font-medium text-ink">
                          [{fail.type === 'github' ? 'GH' : '新闻'}] {fail.label}
                        </span>
                        <span className="shrink-0 truncate text-[11.5px] text-danger-ink sm:max-w-[50%]">
                          重试 {fail.aiAttempts} 次 · {fail.aiError ?? '未知错误'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. Sources Management */}
          {activeTab === 'sources' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">信源管理</h2>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-muted">
                    {enabledSourceCount} / {sources.length} 个信源已启用
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void loadSources();
                  }}
                  disabled={sourcesLoading}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-border-strong bg-surface px-3.5 text-xs font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
                >
                  <RotateCcwIcon className="h-3 w-3" />
                  <span>刷新</span>
                </button>
              </div>

              {sourcesError && (
                <p
                  role="alert"
                  className="rounded-xl border border-danger-border bg-danger-bg px-4 py-2.5 text-xs text-danger-ink"
                >
                  {sourcesError}
                </p>
              )}

              {sourcesLoading && sources.length === 0 ? (
                <div className="flat-card divide-y divide-border rounded-2xl">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="space-y-2 px-5 py-4">
                      <div className="h-4 w-1/2 animate-pulse rounded bg-surface-soft" />
                      <div className="h-3 w-3/4 animate-pulse rounded bg-surface-soft" />
                    </div>
                  ))}
                </div>
              ) : sources.length === 0 ? (
                <div className="flat-card rounded-2xl py-12 text-center text-xs text-ink-muted">
                  暂无信源配置
                </div>
              ) : (
                <ul className="flat-card divide-y divide-border overflow-hidden rounded-2xl">
                  {sources.map((src) => {
                    const healthy = Boolean(src.lastFetchedAt) && !src.lastError;
                    const dotClass = !src.isEnabled
                      ? 'bg-border-strong'
                      : src.lastError
                        ? 'bg-status-err'
                        : healthy
                          ? 'bg-status-ok'
                          : 'bg-status-warn';
                    const isBusy = updatingSourceId === src.id;
                    return (
                      <li key={src.id} className="px-5 py-3.5">
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                              />
                              <span
                                className={
                                  src.isEnabled
                                    ? 'truncate text-[14px] font-medium text-ink'
                                    : 'truncate text-[14px] font-medium text-ink-muted'
                                }
                              >
                                {src.name}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-3.5 text-xs tabular-nums text-ink-muted">
                              <span>
                                {src.region === 'domestic' ? '国内' : '国外'} ·{' '}
                                {ADAPTER_LABEL[src.adapterType] ?? src.adapterType}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>限 {src.fetchLimit} 条</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {src.lastFetchedAt
                                  ? `最近 ${formatShanghaiFull(src.lastFetchedAt)}`
                                  : '尚未抓取'}
                              </span>
                              {!src.isEnabled && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>已停用</span>
                                </>
                              )}
                            </div>
                            {src.lastError && (
                              <p className="mt-1 line-clamp-2 pl-3.5 text-xs text-danger-ink">
                                {src.lastError}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5 pl-3.5 sm:pl-0">
                            {src.lastError && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  void handleClearSourceError(src);
                                }}
                                className="h-7.5 rounded-full px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink disabled:opacity-50"
                              >
                                清错
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                void handleToggleSource(src);
                              }}
                              className={
                                src.isEnabled
                                  ? 'h-7.5 rounded-full border border-border-strong bg-surface px-3.5 text-xs font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-50'
                                  : 'h-7.5 rounded-full bg-accent-soft px-3.5 text-xs font-medium text-accent-ink transition-colors hover:opacity-90 disabled:opacity-50'
                              }
                            >
                              {isBusy
                                ? '处理中…'
                                : src.isEnabled
                                  ? '停用'
                                  : '启用'}
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* 3. Sync Logs */}
          {activeTab === 'logs' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">同步日志</h2>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-muted">
                    显示最近 {filteredRuns.length} 条运行记录
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="筛选日志类型"
                    className="inline-flex items-center rounded-full border border-border bg-surface p-0.5 text-xs"
                  >
                    {(
                      [
                        { value: 'all', label: '全部' },
                        { value: 'news', label: '新闻' },
                        { value: 'github', label: 'GitHub' },
                        { value: 'ai', label: 'AI' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={logFilter === opt.value}
                        onClick={() => setLogFilter(opt.value)}
                        className={
                          logFilter === opt.value
                            ? 'rounded-full bg-accent-soft px-3 py-1 font-medium text-accent-ink'
                            : 'rounded-full px-3 py-1 text-ink-muted transition-colors hover:text-ink'
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      void loadRuns();
                    }}
                    disabled={runsLoading}
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-border-strong bg-surface px-3.5 text-xs font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
                  >
                    <RotateCcwIcon className="h-3 w-3" />
                    <span>刷新</span>
                  </button>
                </div>
              </div>

              {runsLoading && runs.length === 0 ? (
                <div className="flat-card divide-y divide-border rounded-2xl">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="space-y-2 px-5 py-4">
                      <div className="h-4 w-2/5 animate-pulse rounded bg-surface-soft" />
                      <div className="h-3 w-3/4 animate-pulse rounded bg-surface-soft" />
                    </div>
                  ))}
                </div>
              ) : runsError ? (
                <p
                  role="alert"
                  className="rounded-xl border border-danger-border bg-danger-bg px-4 py-2.5 text-xs text-danger-ink"
                >
                  {runsError}
                </p>
              ) : filteredRuns.length === 0 ? (
                <div className="flat-card rounded-2xl py-12 text-center text-xs text-ink-muted">
                  暂无匹配的同步记录
                </div>
              ) : (
                <ul className="flat-card divide-y divide-border overflow-hidden rounded-2xl">
                  {filteredRuns.map((run) => (
                    <li key={run.id} className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2 text-[13.5px]">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT_CLASS[run.status]}`}
                          />
                          <span className="font-medium text-ink">
                            {JOB_LABEL[run.jobName] ?? run.jobName}
                          </span>
                          <span className="text-xs text-ink-muted">
                            {STATUS_LABEL[run.status]}
                          </span>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-ink-muted">
                          {formatShanghaiFull(run.startedAt)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-3.5 text-xs tabular-nums text-ink-muted">
                        <span>
                          {run.jobName === 'ai' ? '处理' : '拉取'} {run.fetchedCount}
                        </span>
                        <span>
                          {run.jobName === 'ai' ? '完成' : '新增'} {run.savedCount}
                        </span>
                        <span>
                          耗时{' '}
                          {run.durationMs !== null
                            ? `${(run.durationMs / 1000).toFixed(1)}s`
                            : '—'}
                        </span>
                      </div>
                      {formatRunMeta(run.metaJson) && (
                        <p className="mt-1 pl-3.5 font-mono text-[11.5px] text-ink-muted">
                          {formatRunMeta(run.metaJson)}
                        </p>
                      )}
                      {run.errorMsg && (
                        <p
                          className={
                            run.status === 'success'
                              ? 'mt-1 line-clamp-2 pl-3.5 text-xs text-ink-muted'
                              : 'mt-1 line-clamp-2 pl-3.5 text-xs text-danger-ink'
                          }
                        >
                          {run.errorMsg}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* 4. Personal Projects */}
          {activeTab === 'projects' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">个人项目</h2>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-muted">
                    {visibleProjectCount} / {projects.length} 项对外展示
                  </p>
                </div>

                <button
                  type="button"
                  onClick={openCreateProject}
                  className="inline-flex h-8.5 items-center rounded-full bg-btn-primary-bg px-4 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover"
                >
                  新增项目
                </button>
              </div>

              {projectsError && (
                <p
                  role="alert"
                  className="rounded-xl border border-danger-border bg-danger-bg px-4 py-2.5 text-xs text-danger-ink"
                >
                  {projectsError}
                </p>
              )}

        {projectFormMode !== 'closed' && (
          <form
            onSubmit={handleSaveProject}
            className="flat-card mt-4 rounded-2xl p-5"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-ink">
                {projectFormMode === 'edit' ? '编辑项目' : '新增项目'}
              </h3>
              <button
                type="button"
                onClick={closeProjectForm}
                disabled={projectSaving}
                className="text-xs text-ink-muted transition-colors hover:text-ink disabled:opacity-50"
              >
                收起
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  标识 (slug)
                </span>
                <input
                  type="text"
                  required
                  value={projectForm.slug}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      slug: e.target.value,
                    }))
                  }
                  placeholder="例如：my-tool"
                  className="h-9 w-full rounded-xl border border-border-strong bg-surface-soft px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  项目标题
                </span>
                <input
                  type="text"
                  required
                  value={projectForm.title}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      title: e.target.value,
                    }))
                  }
                  placeholder="例如：效率小助手"
                  className="h-9 w-full rounded-xl border border-border-strong bg-surface-soft px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  一句话简介
                </span>
                <input
                  type="text"
                  required
                  value={projectForm.tagline}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      tagline: e.target.value,
                    }))
                  }
                  placeholder="简短介绍这个项目解决什么问题"
                  className="h-9 w-full rounded-xl border border-border-strong bg-surface-soft px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  详细说明
                </span>
                <textarea
                  rows={2}
                  required
                  value={projectForm.description}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder="补充技术思路、功能亮点等"
                  className="w-full rounded-xl border border-border-strong bg-surface-soft px-3 py-2 text-xs leading-relaxed text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  技术栈（逗号分隔）
                </span>
                <input
                  type="text"
                  value={projectForm.techStackText}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      techStackText: e.target.value,
                    }))
                  }
                  placeholder="React 19, Hono, SQLite"
                  className="h-9 w-full rounded-xl border border-border-strong bg-surface-soft px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  排序权重（越小越靠前）
                </span>
                <input
                  type="number"
                  value={projectForm.sortOrder}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      sortOrder: e.target.value,
                    }))
                  }
                  className="h-9 w-full rounded-xl border border-border-strong bg-surface-soft px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  仓库链接（可选）
                </span>
                <input
                  type="url"
                  value={projectForm.repoUrl}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      repoUrl: e.target.value,
                    }))
                  }
                  placeholder="https://github.com/..."
                  className="h-9 w-full rounded-xl border border-border-strong bg-surface-soft px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  演示链接（可选）
                </span>
                <input
                  type="url"
                  value={projectForm.demoUrl}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      demoUrl: e.target.value,
                    }))
                  }
                  placeholder="https://..."
                  className="h-9 w-full rounded-xl border border-border-strong bg-surface-soft px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
                <input
                  type="checkbox"
                  checked={projectForm.isVisible}
                  onChange={(e) =>
                    setProjectForm((prev) => ({
                      ...prev,
                      isVisible: e.target.checked,
                    }))
                  }
                  className="h-3.5 w-3.5 accent-accent"
                />
                <span>在「关于」页面对外展示</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeProjectForm}
                  disabled={projectSaving}
                  className="h-8 rounded-full px-4 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-soft hover:text-ink disabled:opacity-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={projectSaving}
                  className="h-8 rounded-full bg-btn-primary-bg px-5 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover disabled:opacity-60"
                >
                  {projectSaving ? '保存中…' : '保存项目'}
                </button>
              </div>
            </div>

            {projectFormError && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-ink"
              >
                {projectFormError}
              </p>
            )}
          </form>
        )}

        {projectsLoading && projects.length === 0 ? (
          <div className="flat-card divide-y divide-border rounded-2xl">
            {Array.from({ length: 2 }).map((_, idx) => (
              <div key={idx} className="space-y-2 px-5 py-4">
                <div className="h-4 w-1/3 animate-pulse rounded bg-surface-soft" />
                <div className="h-3 w-2/3 animate-pulse rounded bg-surface-soft" />
              </div>
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="flat-card rounded-2xl py-12 text-center text-xs text-ink-muted">
            暂无项目记录，点击右上角「新增项目」添加。
          </div>
        ) : (
          <ul className="flat-card divide-y divide-border overflow-hidden rounded-2xl">
            {projects.map((project) => {
              const isBusy = busyProjectId === project.id;
              const isConfirming = confirmDeleteId === project.id;
              return (
                <li key={project.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={
                            project.isVisible
                              ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-status-ok'
                              : 'h-1.5 w-1.5 shrink-0 rounded-full bg-border-strong'
                          }
                        />
                        <span
                          className={
                            project.isVisible
                              ? 'text-[14px] font-medium text-ink'
                              : 'text-[14px] font-medium text-ink-muted'
                          }
                        >
                          {project.title}
                        </span>
                        <code className="font-mono text-[11px] text-ink-muted">
                          {project.slug}
                        </code>
                        <span className="text-[11px] tabular-nums text-ink-muted">
                          #{project.sortOrder}
                        </span>
                        {!project.isVisible && (
                          <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[10.5px] text-ink-muted">
                            已隐藏
                          </span>
                        )}
                      </div>
                      <p className="mt-1 pl-3.5 text-xs text-ink-secondary">
                        {project.tagline}
                      </p>
                      {project.techStack.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5 pl-3.5">
                          {project.techStack.map((tech) => (
                            <span
                              key={tech}
                              className="rounded-full bg-surface-soft px-2 py-0.5 text-[10.5px] text-ink-muted"
                            >
                              {tech}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          void handleToggleProjectVisibility(project);
                        }}
                        className="h-7 rounded-full border border-border-strong bg-surface px-3 text-[11px] font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
                      >
                        {project.isVisible ? '隐藏' : '展示'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditProject(project)}
                        className="h-7 rounded-full border border-border-strong bg-surface px-3 text-[11px] font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-50"
                      >
                        编辑
                      </button>
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              void handleDeleteProject(project.id);
                            }}
                            className="h-7 rounded-full border border-danger-border bg-danger-bg px-3 text-[11px] font-medium text-danger-ink transition-colors hover:opacity-90 disabled:opacity-50"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 rounded-full px-2.5 text-[11px] text-ink-muted transition-colors hover:text-ink disabled:opacity-50"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(project.id)}
                          className="h-7 rounded-full px-2.5 text-[11px] text-ink-muted transition-colors hover:bg-danger-bg hover:text-danger-ink disabled:opacity-50"
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
