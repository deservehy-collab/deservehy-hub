import type {
  AdminAiRetryBody,
  AdminAiRetryResponse,
  AdminAiStatusResponse,
  AdminGithubReanalyzeResponse,
  AdminProjectCreate,
  AdminProjectDeleteResponse,
  AdminProjectMutationResponse,
  AdminProjectUpdate,
  AdminSessionResponse,
  AdminSourcesResponse,
  AdminSourceUpdate,
  AdminSourceUpdateResponse,
  AdminSyncRunsResponse,
  GithubTrend,
  GithubTrendCategory,
  GithubTrendDetailResponse,
  GithubTrendsResponse,
  MetaResponse,
  NewsDatesResponse,
  NewsDetailResponse,
  NewsItem,
  NewsListResponse,
  NewsRegionFilter,
  NewsTranslateResponse,
  ProjectsResponse,
  PublicSourcesResponse,
  SyncJobName,
  SyncTriggerResponse,
} from '@hub/shared';

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';

const STATIC_DATA_BASE = `${import.meta.env.BASE_URL || '/'}static-data/`;
const staticJsonCache = new Map<string, Promise<unknown>>();

function fetchStaticJson<T>(filename: string): Promise<T> {
  const existing = staticJsonCache.get(filename);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = fetch(`${STATIC_DATA_BASE}${filename}`)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`静态数据加载失败 (${res.status})`);
      }
      return (await res.json()) as T;
    })
    .catch((err) => {
      staticJsonCache.delete(filename);
      throw err;
    });
  staticJsonCache.set(filename, promise);
  return promise;
}

async function fetchJson<T>(
  url: string,
  options?: {
    signal?: AbortSignal;
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
  },
): Promise<T> {
  const method = options?.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    signal: options?.signal,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) {
    let message = `请求失败 (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function getNews(
  params: {
    region: NewsRegionFilter;
    sourceId?: number;
    date?: string;
    q?: string;
    page?: number;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<NewsListResponse> {
  if (IS_STATIC_MODE) {
    const data = await fetchStaticJson<{ items: NewsItem[] }>('news.json');
    const qLower = params.q?.trim().toLowerCase() || '';
    const filtered = data.items.filter((item) => {
      if (params.region !== 'all' && item.region !== params.region) return false;
      if (params.sourceId !== undefined && item.sourceId !== params.sourceId) {
        return false;
      }
      if (params.date && item.batchDate !== params.date) return false;
      if (qLower) {
        const hay = [
          item.title,
          item.titleZh ?? '',
          item.titleEn ?? '',
          item.summary ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
    const page = params.page ?? 1;
    const limit = params.limit ?? 20;
    const start = (page - 1) * limit;
    return {
      items: filtered.slice(start, start + limit),
      total: filtered.length,
      page,
      limit,
      date: params.date ?? null,
    };
  }

  const search = new URLSearchParams();
  search.set('region', params.region);
  if (params.sourceId !== undefined) search.set('sourceId', String(params.sourceId));
  if (params.date) search.set('date', params.date);
  if (params.q) search.set('q', params.q);
  if (params.page) search.set('page', String(params.page));
  if (params.limit) search.set('limit', String(params.limit));
  return fetchJson<NewsListResponse>(`/api/news?${search.toString()}`, { signal });
}

export async function getNewsById(
  id: number,
  signal?: AbortSignal,
): Promise<NewsDetailResponse> {
  if (IS_STATIC_MODE) {
    const data = await fetchStaticJson<{ items: NewsItem[] }>('news.json');
    const match = data.items.find((item) => item.id === id);
    if (!match) {
      throw new Error('新闻条目不存在');
    }
    return { item: match };
  }
  return fetchJson<NewsDetailResponse>(`/api/news/${id}`, { signal });
}

export function translateNewsBatch(
  ids: number[],
  lang: 'zh' | 'en',
  signal?: AbortSignal,
): Promise<NewsTranslateResponse> {
  if (IS_STATIC_MODE) {
    return Promise.resolve({ items: [], configured: false });
  }
  return fetchJson<NewsTranslateResponse>('/api/news/translate', {
    method: 'POST',
    body: { ids, lang },
    signal,
  });
}

export function getPublicSources(
  signal?: AbortSignal,
): Promise<PublicSourcesResponse> {
  if (IS_STATIC_MODE) {
    return fetchStaticJson<PublicSourcesResponse>('sources.json');
  }
  return fetchJson<PublicSourcesResponse>('/api/sources', { signal });
}

export async function getNewsDates(
  signal?: AbortSignal,
): Promise<NewsDatesResponse> {
  if (IS_STATIC_MODE) {
    const data = await fetchStaticJson<{ items: NewsItem[] }>('news.json');
    const counts = new Map<string, number>();
    for (const item of data.items) {
      counts.set(item.batchDate, (counts.get(item.batchDate) ?? 0) + 1);
    }
    const dates = Array.from(counts.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 30);
    return { dates };
  }
  return fetchJson<NewsDatesResponse>('/api/news/dates', { signal });
}

export async function getGithubTrendById(
  id: number,
  signal?: AbortSignal,
): Promise<GithubTrendDetailResponse> {
  if (IS_STATIC_MODE) {
    const data = await fetchStaticJson<{ items: GithubTrend[] }>('github.json');
    const match = data.items.find((item) => item.id === id);
    if (!match) {
      throw new Error('GitHub 热点记录不存在');
    }
    return { item: match };
  }
  return fetchJson<GithubTrendDetailResponse>(`/api/github/trends/${id}`, {
    signal,
  });
}

export async function getGithubTrends(
  params: {
    category?: GithubTrendCategory;
    date?: string;
    language?: string;
    q?: string;
  },
  signal?: AbortSignal,
): Promise<GithubTrendsResponse> {
  const category = params.category ?? 'new';
  if (IS_STATIC_MODE) {
    const data = await fetchStaticJson<{ items: GithubTrend[] }>('github.json');
    const catItems = data.items.filter(
      (item) => (item.category ?? 'new') === category,
    );
    const dateSet = new Set<string>();
    for (const item of catItems) dateSet.add(item.batchDate);
    const availableDates = Array.from(dateSet).sort((a, b) =>
      b.localeCompare(a),
    );
    const targetDate = params.date ?? availableDates[0] ?? null;
    if (!targetDate) {
      return { items: [], date: null, availableDates: [], languages: [] };
    }
    const dateItems = catItems.filter((item) => item.batchDate === targetDate);
    const langSet = new Set<string>();
    for (const item of dateItems) {
      if (item.language) langSet.add(item.language);
    }
    const languages = Array.from(langSet).sort((a, b) => a.localeCompare(b));
    const qLower = params.q?.trim().toLowerCase() || '';
    const items = dateItems
      .filter((item) => {
        if (params.language && item.language !== params.language) return false;
        if (qLower) {
          const hay = [
            item.repoFullName,
            item.description ?? '',
            item.summaryZh ?? '',
            item.topics.join(' '),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort((a, b) => a.rank - b.rank || a.id - b.id);
    return { items, date: targetDate, availableDates, languages };
  }

  const search = new URLSearchParams();
  if (params.category) search.set('category', params.category);
  if (params.date) search.set('date', params.date);
  if (params.language) search.set('language', params.language);
  if (params.q) search.set('q', params.q);
  const qs = search.toString();
  return fetchJson<GithubTrendsResponse>(
    qs ? `/api/github/trends?${qs}` : '/api/github/trends',
    { signal },
  );
}

export function getProjects(signal?: AbortSignal): Promise<ProjectsResponse> {
  if (IS_STATIC_MODE) {
    return fetchStaticJson<ProjectsResponse>('projects.json');
  }
  return fetchJson<ProjectsResponse>('/api/projects', { signal });
}

export function getMeta(signal?: AbortSignal): Promise<MetaResponse> {
  if (IS_STATIC_MODE) {
    return fetchStaticJson<MetaResponse>('meta.json');
  }
  return fetchJson<MetaResponse>('/api/meta', { signal });
}

export function getAdminSession(
  signal?: AbortSignal,
): Promise<AdminSessionResponse> {
  if (IS_STATIC_MODE) {
    return Promise.resolve({ authenticated: false, configured: false });
  }
  return fetchJson<AdminSessionResponse>('/api/admin/session', { signal });
}

export function loginAdmin(password: string): Promise<AdminSessionResponse> {
  return fetchJson<AdminSessionResponse>('/api/admin/login', {
    method: 'POST',
    body: { password },
  });
}

export function logoutAdmin(): Promise<AdminSessionResponse> {
  return fetchJson<AdminSessionResponse>('/api/admin/logout', {
    method: 'POST',
  });
}

export function getAdminSyncRuns(
  signal?: AbortSignal,
): Promise<AdminSyncRunsResponse> {
  return fetchJson<AdminSyncRunsResponse>('/api/admin/sync-runs', { signal });
}

export function triggerAdminSync(
  job: SyncJobName,
): Promise<SyncTriggerResponse> {
  return fetchJson<SyncTriggerResponse>(`/api/sync/${job}`, {
    method: 'POST',
  });
}

export function getAdminSources(
  signal?: AbortSignal,
): Promise<AdminSourcesResponse> {
  return fetchJson<AdminSourcesResponse>('/api/admin/sources', { signal });
}

export function updateAdminSource(
  id: number,
  body: AdminSourceUpdate,
): Promise<AdminSourceUpdateResponse> {
  return fetchJson<AdminSourceUpdateResponse>(`/api/admin/sources/${id}`, {
    method: 'PATCH',
    body,
  });
}

export function getAdminProjects(
  signal?: AbortSignal,
): Promise<ProjectsResponse> {
  return fetchJson<ProjectsResponse>('/api/admin/projects', { signal });
}

export function createAdminProject(
  body: AdminProjectCreate,
): Promise<AdminProjectMutationResponse> {
  return fetchJson<AdminProjectMutationResponse>('/api/admin/projects', {
    method: 'POST',
    body,
  });
}

export function updateAdminProject(
  id: number,
  body: AdminProjectUpdate,
): Promise<AdminProjectMutationResponse> {
  return fetchJson<AdminProjectMutationResponse>(`/api/admin/projects/${id}`, {
    method: 'PATCH',
    body,
  });
}

export function deleteAdminProject(
  id: number,
): Promise<AdminProjectDeleteResponse> {
  return fetchJson<AdminProjectDeleteResponse>(`/api/admin/projects/${id}`, {
    method: 'DELETE',
  });
}

export function getAdminAiStatus(
  signal?: AbortSignal,
): Promise<AdminAiStatusResponse> {
  return fetchJson<AdminAiStatusResponse>('/api/admin/ai/status', { signal });
}

export function retryAdminAiFailed(
  body: AdminAiRetryBody = { target: 'all' },
): Promise<AdminAiRetryResponse> {
  return fetchJson<AdminAiRetryResponse>('/api/admin/ai/retry-failed', {
    method: 'POST',
    body,
  });
}

export function reanalyzeAdminGithub(
  id: number,
  immediate = false,
): Promise<AdminGithubReanalyzeResponse> {
  const qs = immediate ? '?immediate=1' : '';
  return fetchJson<AdminGithubReanalyzeResponse>(
    `/api/admin/github/${id}/reanalyze${qs}`,
    { method: 'POST' },
  );
}

const shanghaiDateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const shanghaiFullFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatShanghaiShort(ms: number | null | undefined): string {
  if (!ms) return '—';
  return shanghaiDateTimeFormatter.format(new Date(ms));
}

export function formatShanghaiFull(ms: number | null | undefined): string {
  if (!ms) return '尚未同步';
  return shanghaiFullFormatter.format(new Date(ms));
}
