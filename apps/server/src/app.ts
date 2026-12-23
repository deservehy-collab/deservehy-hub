import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import {
  adminAiRetryBodySchema,
  adminLoginBodySchema,
  adminProjectCreateSchema,
  adminProjectUpdateSchema,
  adminSourceUpdateSchema,
  githubAnalysisSchema,
  githubTrendsQuerySchema,
  newsQuerySchema,
  newsTranslateBodySchema,
  syncJobParamSchema,
  type AiQueueCounts,
  type AiStatus,
  type GithubAnalysis,
} from '@hub/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import { isBaiduTranslateConfigured } from './ai/baidu-translate.ts';
import { resolveFallbackTarget } from './ai/client.ts';
import {
  analyzeSingleGithubTrend,
  forceReanalyzeGithubIds,
  runAiEnrich,
  translateNewsItemsOnDemand,
} from './ai/enrich.ts';
import { config, getAiConfig, getTranslateConfig, WEB_DIST_DIR } from './config.ts';
import { db } from './db/index.ts';
import {
  githubTrends,
  newsItems,
  projects,
  sources,
  syncRuns,
} from './db/schema.ts';
import { syncGithubTrends } from './sync/github/index.ts';
import { syncNews } from './sync/news/index.ts';
import { SyncAlreadyRunningError } from './sync/runner.ts';

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

const ADMIN_COOKIE_NAME = 'deservehy_admin_session';
const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_RATE_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;
const TRANSLATE_RATE_WINDOW_MS = 60 * 1000;
const TRANSLATE_MAX_PER_WINDOW = 25;

function parseGithubAnalysis(raw: string | null | undefined): GithubAnalysis | null {
  if (!raw) return null;
  try {
    const parsedJson: unknown = JSON.parse(raw);
    const validated = githubAnalysisSchema.safeParse(parsedJson);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

function normalizeAiStatus(raw: string | null | undefined): AiStatus {
  if (
    raw === 'pending' ||
    raw === 'processing' ||
    raw === 'done' ||
    raw === 'failed' ||
    raw === 'skipped'
  ) {
    return raw;
  }
  return 'pending';
}

function emptyAiCounts(): AiQueueCounts {
  return { pending: 0, processing: 0, done: 0, failed: 0, skipped: 0 };
}

function serializeGithubTrendRow(row: typeof githubTrends.$inferSelect) {
  return {
    id: row.id,
    category: row.category,
    batchDate: row.batchDate,
    rank: row.rank,
    repoFullName: row.repoFullName,
    repoUrl: row.repoUrl,
    defaultBranch: row.defaultBranch ?? null,
    description: row.description,
    language: row.language,
    stars: row.stars,
    starsDelta: row.starsDelta ?? null,
    forks: row.forks,
    license: row.license,
    topics: parseJsonStringArray(row.topicsJson),
    pushedAt: row.pushedAt,
    createdAt: row.createdAt,
    summaryZh: row.summaryZh,
    worthReason: row.worthReason,
    analysis: parseGithubAnalysis(row.analysisJson),
    aiStatus: normalizeAiStatus(row.aiStatus),
    aiAnalyzedAt: row.aiAnalyzedAt ?? null,
  };
}

function serializeProjectRow(row: typeof projects.$inferSelect) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    tagline: row.tagline,
    description: row.description,
    techStack: parseJsonStringArray(row.techStackJson),
    repoUrl: row.repoUrl,
    demoUrl: row.demoUrl,
    sortOrder: row.sortOrder,
    isVisible: row.isVisible,
  };
}

function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number.parseInt(raw, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: unknown; message?: unknown; cause?: unknown };
  if (candidate.code === 'SQLITE_CONSTRAINT_UNIQUE') return true;
  if (
    typeof candidate.message === 'string' &&
    candidate.message.includes('UNIQUE constraint failed')
  ) {
    return true;
  }
  if (candidate.cause && typeof candidate.cause === 'object') {
    return isUniqueConstraintError(candidate.cause);
  }
  return false;
}

function tokensEqual(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function getSessionSecret(adminToken: string): Buffer {
  return createHash('sha256')
    .update(`deservehy-admin-session:${adminToken}`)
    .digest();
}

function signSessionToken(adminToken: string): string {
  const expMs = Date.now() + ADMIN_SESSION_TTL_MS;
  const nonce = randomBytes(16).toString('hex');
  const payload = `${expMs}.${nonce}`;
  const sig = createHmac('sha256', getSessionSecret(adminToken))
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(
  token: string | undefined,
  adminToken: string,
): boolean {
  if (!token || !adminToken) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expRaw, nonce, sig] = parts;
  if (!expRaw || !nonce || !sig || !/^\d+$/.test(expRaw) || !/^[0-9a-f]{64}$/i.test(sig)) {
    return false;
  }
  const expMs = Number(expRaw);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    return false;
  }
  const expectedSig = createHmac('sha256', getSessionSecret(adminToken))
    .update(`${expRaw}.${nonce}`)
    .digest('hex');
  return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expectedSig, 'hex'));
}

function getClientKey(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return c.req.header('x-real-ip')?.trim() || 'local';
}

function isHttpsRequest(c: Context): boolean {
  const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function isAdminRequest(c: Context): boolean {
  if (!config.adminToken) return false;

  const authHeader = c.req.header('Authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = match?.[1]?.trim() ?? '';
  if (bearerToken && tokensEqual(bearerToken, config.adminToken)) {
    return true;
  }

  const cookieToken = getCookie(c, ADMIN_COOKIE_NAME);
  return verifySessionToken(cookieToken, config.adminToken);
}

function requireAdmin(c: Context) {
  if (!config.adminToken) {
    return c.json({ error: '管理员功能未启用（未配置 ADMIN_TOKEN）' }, 503);
  }
  if (!isAdminRequest(c)) {
    return c.json({ error: '请先登录管理员账号' }, 401);
  }
  return null;
}

export function createApp() {
  const app = new Hono();
  const loginAttempts = new Map<string, { count: number; resetAt: number }>();
  const translateRates = new Map<string, { count: number; resetAt: number }>();

  function isTranslateRateLimited(key: string): boolean {
    const now = Date.now();
    const entry = translateRates.get(key);
    if (!entry || now >= entry.resetAt) {
      translateRates.set(key, { count: 1, resetAt: now + TRANSLATE_RATE_WINDOW_MS });
      return false;
    }
    if (entry.count >= TRANSLATE_MAX_PER_WINDOW) {
      return true;
    }
    entry.count += 1;
    return false;
  }

  function isLoginRateLimited(key: string): boolean {
    const entry = loginAttempts.get(key);
    if (!entry) return false;
    if (Date.now() >= entry.resetAt) {
      loginAttempts.delete(key);
      return false;
    }
    return entry.count >= LOGIN_MAX_FAILURES;
  }

  function recordLoginFailure(key: string): void {
    const now = Date.now();
    const entry = loginAttempts.get(key);
    if (!entry || now >= entry.resetAt) {
      loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_RATE_WINDOW_MS });
      return;
    }
    entry.count += 1;
  }

  app.use('*', logger());
  app.use('*', secureHeaders());

  // 1. GET /api/news
  app.get('/api/news', (c) => {
    const parsed = newsQuerySchema.safeParse({
      region: c.req.query('region') || undefined,
      sourceId: c.req.query('sourceId') || undefined,
      date: c.req.query('date') || undefined,
      q: c.req.query('q') || undefined,
      page: c.req.query('page') || undefined,
      limit: c.req.query('limit') || undefined,
    });

    if (!parsed.success) {
      return c.json(
        { error: '请求参数无效', issues: parsed.error.issues },
        400,
      );
    }

    const query = parsed.data;
    const conditions: SQL[] = [];

    if (query.region !== 'all') {
      conditions.push(eq(newsItems.region, query.region));
    }
    if (query.sourceId !== undefined) {
      conditions.push(eq(newsItems.sourceId, query.sourceId));
    }
    if (query.date) {
      conditions.push(eq(newsItems.batchDate, query.date));
    }
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      const kwCondition = or(
        sql`${newsItems.title} LIKE ${pattern} ESCAPE '\\'`,
        sql`COALESCE(${newsItems.titleZh}, '') LIKE ${pattern} ESCAPE '\\'`,
        sql`COALESCE(${newsItems.titleEn}, '') LIKE ${pattern} ESCAPE '\\'`,
        sql`COALESCE(${newsItems.summary}, '') LIKE ${pattern} ESCAPE '\\'`,
      );
      if (kwCondition) {
        conditions.push(kwCondition);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [countRow] = db
      .select({ value: count() })
      .from(newsItems)
      .where(whereClause)
      .all();

    const rows = db
      .select({
        id: newsItems.id,
        sourceId: newsItems.sourceId,
        sourceName: sources.name,
        region: newsItems.region,
        batchDate: newsItems.batchDate,
        originalUrl: newsItems.originalUrl,
        urlHash: newsItems.urlHash,
        title: newsItems.title,
        summary: newsItems.summary,
        extraUrl: newsItems.extraUrl,
        score: newsItems.score,
        publishedAt: newsItems.publishedAt,
        createdAt: newsItems.createdAt,
        titleZh: newsItems.titleZh,
        summaryZh: newsItems.summaryZh,
        titleEn: newsItems.titleEn,
        summaryEn: newsItems.summaryEn,
        aiStatus: newsItems.aiStatus,
        aiAnalyzedAt: newsItems.aiAnalyzedAt,
      })
      .from(newsItems)
      .leftJoin(sources, eq(newsItems.sourceId, sources.id))
      .where(whereClause)
      .orderBy(desc(newsItems.publishedAt), desc(newsItems.id))
      .limit(query.limit)
      .offset(offset)
      .all();

    return c.json({
      items: rows.map((row) => ({
        ...row,
        sourceName: row.sourceName ?? undefined,
        aiStatus: normalizeAiStatus(row.aiStatus),
        aiAnalyzedAt: row.aiAnalyzedAt ?? null,
      })),
      total: countRow?.value ?? 0,
      page: query.page,
      limit: query.limit,
      date: query.date ?? null,
    });
  });

  // 2. GET /api/news/dates
  app.get('/api/news/dates', (c) => {
    const rows = db
      .select({
        date: newsItems.batchDate,
        count: count(),
      })
      .from(newsItems)
      .groupBy(newsItems.batchDate)
      .orderBy(desc(newsItems.batchDate))
      .limit(30)
      .all();

    return c.json({ dates: rows });
  });

  // 2b. GET /api/news/:id
  app.get('/api/news/:id', (c) => {
    const id = parsePositiveIntId(c.req.param('id'));
    if (!id) {
      return c.json({ error: '无效的新闻 ID' }, 400);
    }

    const [row] = db
      .select({
        id: newsItems.id,
        sourceId: newsItems.sourceId,
        sourceName: sources.name,
        region: newsItems.region,
        batchDate: newsItems.batchDate,
        originalUrl: newsItems.originalUrl,
        urlHash: newsItems.urlHash,
        title: newsItems.title,
        summary: newsItems.summary,
        extraUrl: newsItems.extraUrl,
        score: newsItems.score,
        publishedAt: newsItems.publishedAt,
        createdAt: newsItems.createdAt,
        titleZh: newsItems.titleZh,
        summaryZh: newsItems.summaryZh,
        titleEn: newsItems.titleEn,
        summaryEn: newsItems.summaryEn,
        aiStatus: newsItems.aiStatus,
        aiAnalyzedAt: newsItems.aiAnalyzedAt,
      })
      .from(newsItems)
      .leftJoin(sources, eq(newsItems.sourceId, sources.id))
      .where(eq(newsItems.id, id))
      .limit(1)
      .all();

    if (!row) {
      return c.json({ error: '新闻条目不存在' }, 404);
    }

    return c.json({
      item: {
        ...row,
        sourceName: row.sourceName ?? undefined,
        aiStatus: normalizeAiStatus(row.aiStatus),
        aiAnalyzedAt: row.aiAnalyzedAt ?? null,
      },
    });
  });

  // 2b-2. POST /api/news/translate (即时按需翻译 + SQLite 缓存 + IP 限流防刷)
  app.post('/api/news/translate', async (c) => {
    const clientKey = getClientKey(c);
    if (isTranslateRateLimited(clientKey)) {
      return c.json({ error: '翻译请求过于频繁，请稍后再试' }, 429);
    }

    let rawBody: unknown = null;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: '请求体格式无效' }, 400);
    }

    const parsed = newsTranslateBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: '翻译参数无效（单次最多 10 条）' }, 400);
    }

    const uniqueIds = Array.from(new Set(parsed.data.ids));
    const { configured } = await translateNewsItemsOnDemand(
      uniqueIds,
      parsed.data.lang,
    );

    const rows = db
      .select({
        id: newsItems.id,
        sourceId: newsItems.sourceId,
        sourceName: sources.name,
        region: newsItems.region,
        batchDate: newsItems.batchDate,
        originalUrl: newsItems.originalUrl,
        urlHash: newsItems.urlHash,
        title: newsItems.title,
        summary: newsItems.summary,
        extraUrl: newsItems.extraUrl,
        score: newsItems.score,
        publishedAt: newsItems.publishedAt,
        createdAt: newsItems.createdAt,
        titleZh: newsItems.titleZh,
        summaryZh: newsItems.summaryZh,
        titleEn: newsItems.titleEn,
        summaryEn: newsItems.summaryEn,
        aiStatus: newsItems.aiStatus,
        aiAnalyzedAt: newsItems.aiAnalyzedAt,
      })
      .from(newsItems)
      .leftJoin(sources, eq(newsItems.sourceId, sources.id))
      .where(inArray(newsItems.id, uniqueIds))
      .all();

    return c.json({
      configured,
      items: rows.map((row) => ({
        ...row,
        sourceName: row.sourceName ?? undefined,
        aiStatus: normalizeAiStatus(row.aiStatus),
        aiAnalyzedAt: row.aiAnalyzedAt ?? null,
      })),
    });
  });

  // 2c. GET /api/sources (公开只读基础信息，严禁返回 url / lastError)
  app.get('/api/sources', (c) => {
    const rows = db
      .select({
        id: sources.id,
        name: sources.name,
        region: sources.region,
      })
      .from(sources)
      .where(eq(sources.isEnabled, true))
      .orderBy(asc(sources.id))
      .all();

    return c.json({ items: rows });
  });

  // 3. GET /api/github/trends
  app.get('/api/github/trends', (c) => {
    const parsed = githubTrendsQuerySchema.safeParse({
      category: c.req.query('category') || undefined,
      date: c.req.query('date') || undefined,
      language: c.req.query('language') || undefined,
      q: c.req.query('q') || undefined,
    });

    if (!parsed.success) {
      return c.json(
        { error: '请求参数无效', issues: parsed.error.issues },
        400,
      );
    }

    const query = parsed.data;
    const availableDateRows = db
      .selectDistinct({ date: githubTrends.batchDate })
      .from(githubTrends)
      .where(eq(githubTrends.category, query.category))
      .orderBy(desc(githubTrends.batchDate))
      .limit(30)
      .all();

    const availableDates = availableDateRows.map((r) => r.date);
    const targetDate = query.date ?? availableDates[0] ?? null;

    if (!targetDate) {
      return c.json({
        items: [],
        date: null,
        availableDates,
        languages: [],
      });
    }

    const languageRows = db
      .selectDistinct({ language: githubTrends.language })
      .from(githubTrends)
      .where(
        and(
          eq(githubTrends.category, query.category),
          eq(githubTrends.batchDate, targetDate),
          isNotNull(githubTrends.language),
        ),
      )
      .orderBy(asc(githubTrends.language))
      .all();

    const languages = languageRows
      .map((r) => r.language)
      .filter((lang): lang is string => Boolean(lang));

    const conditions: SQL[] = [
      eq(githubTrends.category, query.category),
      eq(githubTrends.batchDate, targetDate),
    ];
    if (query.language) {
      conditions.push(eq(githubTrends.language, query.language));
    }
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      const kwCondition = or(
        sql`${githubTrends.repoFullName} LIKE ${pattern} ESCAPE '\\'`,
        sql`COALESCE(${githubTrends.description}, '') LIKE ${pattern} ESCAPE '\\'`,
        sql`COALESCE(${githubTrends.summaryZh}, '') LIKE ${pattern} ESCAPE '\\'`,
        sql`${githubTrends.topicsJson} LIKE ${pattern} ESCAPE '\\'`,
      );
      if (kwCondition) {
        conditions.push(kwCondition);
      }
    }

    const rows = db
      .select()
      .from(githubTrends)
      .where(and(...conditions))
      .orderBy(asc(githubTrends.rank), asc(githubTrends.id))
      .all();

    return c.json({
      items: rows.map(serializeGithubTrendRow),
      date: targetDate,
      availableDates,
      languages,
    });
  });

  // 3b. GET /api/github/trends/:id
  app.get('/api/github/trends/:id', (c) => {
    const id = parsePositiveIntId(c.req.param('id'));
    if (!id) {
      return c.json({ error: '无效的项目 ID' }, 400);
    }

    const [row] = db
      .select()
      .from(githubTrends)
      .where(eq(githubTrends.id, id))
      .limit(1)
      .all();

    if (!row) {
      return c.json({ error: 'GitHub 热点记录不存在' }, 404);
    }

    return c.json({ item: serializeGithubTrendRow(row) });
  });

  // 4. GET /api/projects
  app.get('/api/projects', (c) => {
    const rows = db
      .select()
      .from(projects)
      .where(eq(projects.isVisible, true))
      .orderBy(asc(projects.sortOrder), asc(projects.id))
      .all();

    return c.json({
      items: rows.map(serializeProjectRow),
    });
  });

  // 5. GET /api/meta
  app.get('/api/meta', (c) => {
    const [latestNews] = db
      .select({ finishedAt: syncRuns.finishedAt })
      .from(syncRuns)
      .where(
        and(
          eq(syncRuns.jobName, 'news'),
          inArray(syncRuns.status, ['success', 'partial']),
          isNotNull(syncRuns.finishedAt),
        ),
      )
      .orderBy(desc(syncRuns.finishedAt), desc(syncRuns.id))
      .limit(1)
      .all();

    const [latestGithub] = db
      .select({ finishedAt: syncRuns.finishedAt })
      .from(syncRuns)
      .where(
        and(
          eq(syncRuns.jobName, 'github'),
          inArray(syncRuns.status, ['success', 'partial']),
          isNotNull(syncRuns.finishedAt),
        ),
      )
      .orderBy(desc(syncRuns.finishedAt), desc(syncRuns.id))
      .limit(1)
      .all();

    const enabledSources = db
      .select({
        id: sources.id,
        name: sources.name,
        region: sources.region,
        adapterType: sources.adapterType,
        lastFetchedAt: sources.lastFetchedAt,
        lastError: sources.lastError,
      })
      .from(sources)
      .where(eq(sources.isEnabled, true))
      .orderBy(asc(sources.id))
      .all();

    return c.json({
      lastNewsSyncAt: latestNews?.finishedAt ?? null,
      lastGithubSyncAt: latestGithub?.finishedAt ?? null,
      sources: enabledSources,
    });
  });

  // 6. Admin auth & sync-runs endpoints
  app.get('/api/admin/session', (c) => {
    return c.json({
      authenticated: isAdminRequest(c),
      configured: Boolean(config.adminToken),
    });
  });

  app.post('/api/admin/login', async (c) => {
    if (!config.adminToken) {
      return c.json(
        { error: '管理员登录未启用（请先在 .env 中配置 ADMIN_TOKEN）' },
        503,
      );
    }

    const clientKey = getClientKey(c);
    if (isLoginRateLimited(clientKey)) {
      return c.json({ error: '尝试次数过多，请稍后再试' }, 429);
    }

    let rawBody: unknown = null;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: '请求体格式无效' }, 400);
    }

    const parsed = adminLoginBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '请输入管理员密码' },
        400,
      );
    }

    if (!tokensEqual(parsed.data.password, config.adminToken)) {
      recordLoginFailure(clientKey);
      return c.json({ error: '管理员密码错误' }, 401);
    }

    loginAttempts.delete(clientKey);
    const sessionToken = signSessionToken(config.adminToken);
    setCookie(c, ADMIN_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: Math.floor(ADMIN_SESSION_TTL_MS / 1000),
      secure: isHttpsRequest(c),
    });

    return c.json({
      authenticated: true,
      configured: true,
    });
  });

  app.post('/api/admin/logout', (c) => {
    deleteCookie(c, ADMIN_COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
      secure: isHttpsRequest(c),
    });
    return c.json({
      authenticated: false,
      configured: Boolean(config.adminToken),
    });
  });

  app.get('/api/admin/sync-runs', (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const rows = db
      .select()
      .from(syncRuns)
      .orderBy(desc(syncRuns.startedAt), desc(syncRuns.id))
      .limit(20)
      .all();

    return c.json({ runs: rows });
  });

  app.get('/api/admin/sources', (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const rows = db.select().from(sources).orderBy(asc(sources.id)).all();
    return c.json({ items: rows });
  });

  app.patch('/api/admin/sources/:id', async (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const id = parsePositiveIntId(c.req.param('id'));
    if (!id) {
      return c.json({ error: '无效的信源 ID' }, 400);
    }

    let rawBody: unknown = null;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: '请求体格式无效' }, 400);
    }

    const parsed = adminSourceUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '请求参数无效' },
        400,
      );
    }

    const updates: Partial<typeof sources.$inferInsert> = {};
    if (parsed.data.isEnabled !== undefined) {
      updates.isEnabled = parsed.data.isEnabled;
    }
    if (parsed.data.fetchLimit !== undefined) {
      updates.fetchLimit = parsed.data.fetchLimit;
    }
    if (parsed.data.clearError === true) {
      updates.lastError = null;
    }

    const [updated] = db
      .update(sources)
      .set(updates)
      .where(eq(sources.id, id))
      .returning()
      .all();

    if (!updated) {
      return c.json({ error: '信源不存在' }, 404);
    }

    return c.json({ item: updated });
  });

  app.get('/api/admin/projects', (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const rows = db
      .select()
      .from(projects)
      .orderBy(asc(projects.sortOrder), asc(projects.id))
      .all();

    return c.json({ items: rows.map(serializeProjectRow) });
  });

  app.post('/api/admin/projects', async (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    let rawBody: unknown = null;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: '请求体格式无效' }, 400);
    }

    const parsed = adminProjectCreateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '项目参数无效' },
        400,
      );
    }

    try {
      const [created] = db
        .insert(projects)
        .values({
          slug: parsed.data.slug,
          title: parsed.data.title,
          tagline: parsed.data.tagline,
          description: parsed.data.description,
          techStackJson: JSON.stringify(parsed.data.techStack),
          repoUrl: parsed.data.repoUrl,
          demoUrl: parsed.data.demoUrl,
          sortOrder: parsed.data.sortOrder,
          isVisible: parsed.data.isVisible,
        })
        .returning()
        .all();

      if (!created) {
        return c.json({ error: '创建项目失败' }, 500);
      }
      return c.json({ item: serializeProjectRow(created) }, 201);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return c.json({ error: '项目 slug 已存在，请换一个标识' }, 409);
      }
      throw err;
    }
  });

  app.patch('/api/admin/projects/:id', async (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const id = parsePositiveIntId(c.req.param('id'));
    if (!id) {
      return c.json({ error: '无效的项目 ID' }, 400);
    }

    let rawBody: unknown = null;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: '请求体格式无效' }, 400);
    }

    const parsed = adminProjectUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '项目参数无效' },
        400,
      );
    }

    const updates: Partial<typeof projects.$inferInsert> = {};
    if (parsed.data.slug !== undefined) updates.slug = parsed.data.slug;
    if (parsed.data.title !== undefined) updates.title = parsed.data.title;
    if (parsed.data.tagline !== undefined) updates.tagline = parsed.data.tagline;
    if (parsed.data.description !== undefined) {
      updates.description = parsed.data.description;
    }
    if (parsed.data.techStack !== undefined) {
      updates.techStackJson = JSON.stringify(parsed.data.techStack);
    }
    if (parsed.data.repoUrl !== undefined) updates.repoUrl = parsed.data.repoUrl;
    if (parsed.data.demoUrl !== undefined) updates.demoUrl = parsed.data.demoUrl;
    if (parsed.data.sortOrder !== undefined) {
      updates.sortOrder = parsed.data.sortOrder;
    }
    if (parsed.data.isVisible !== undefined) {
      updates.isVisible = parsed.data.isVisible;
    }

    try {
      const [updated] = db
        .update(projects)
        .set(updates)
        .where(eq(projects.id, id))
        .returning()
        .all();

      if (!updated) {
        return c.json({ error: '项目不存在' }, 404);
      }
      return c.json({ item: serializeProjectRow(updated) });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return c.json({ error: '项目 slug 已存在，请换一个标识' }, 409);
      }
      throw err;
    }
  });

  app.delete('/api/admin/projects/:id', (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const id = parsePositiveIntId(c.req.param('id'));
    if (!id) {
      return c.json({ error: '无效的项目 ID' }, 400);
    }

    const [deleted] = db
      .delete(projects)
      .where(eq(projects.id, id))
      .returning({ id: projects.id })
      .all();

    if (!deleted) {
      return c.json({ error: '项目不存在' }, 404);
    }

    return c.json({ deletedId: deleted.id });
  });

  // 6b. Admin AI status & controls
  app.get('/api/admin/ai/status', (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const aiConfig = getAiConfig();
    const fallbackTarget = resolveFallbackTarget(aiConfig);
    const translateConfig = getTranslateConfig();
    const translateProvider = isBaiduTranslateConfigured(translateConfig)
      ? 'baidu'
      : 'none';
    const githubCounts = emptyAiCounts();
    const ghGroupRows = db
      .select({ status: githubTrends.aiStatus, value: count() })
      .from(githubTrends)
      .groupBy(githubTrends.aiStatus)
      .all();
    for (const r of ghGroupRows) {
      githubCounts[normalizeAiStatus(r.status)] += r.value;
    }

    const newsCounts = emptyAiCounts();
    const newsGroupRows = db
      .select({ status: newsItems.aiStatus, value: count() })
      .from(newsItems)
      .groupBy(newsItems.aiStatus)
      .all();
    for (const r of newsGroupRows) {
      newsCounts[normalizeAiStatus(r.status)] += r.value;
    }

    const ghFailures = db
      .select({
        id: githubTrends.id,
        label: githubTrends.repoFullName,
        aiAttempts: githubTrends.aiAttempts,
        aiError: githubTrends.aiError,
        aiAnalyzedAt: githubTrends.aiAnalyzedAt,
      })
      .from(githubTrends)
      .where(eq(githubTrends.aiStatus, 'failed'))
      .orderBy(desc(githubTrends.aiAnalyzedAt), desc(githubTrends.id))
      .limit(5)
      .all()
      .map((row) => ({
        type: 'github' as const,
        id: row.id,
        label: row.label,
        aiAttempts: row.aiAttempts,
        aiError: row.aiError,
        _ts: row.aiAnalyzedAt ?? 0,
      }));

    const newsFailures = db
      .select({
        id: newsItems.id,
        label: newsItems.title,
        aiAttempts: newsItems.aiAttempts,
        aiError: newsItems.aiError,
        aiAnalyzedAt: newsItems.aiAnalyzedAt,
      })
      .from(newsItems)
      .where(eq(newsItems.aiStatus, 'failed'))
      .orderBy(desc(newsItems.aiAnalyzedAt), desc(newsItems.id))
      .limit(5)
      .all()
      .map((row) => ({
        type: 'news' as const,
        id: row.id,
        label: row.label,
        aiAttempts: row.aiAttempts,
        aiError: row.aiError,
        _ts: row.aiAnalyzedAt ?? 0,
      }));

    const recentFailures = [...ghFailures, ...newsFailures]
      .sort((a, b) => b._ts - a._ts)
      .slice(0, 8)
      .map(({ _ts: _ignored, ...rest }) => rest);

    return c.json({
      configured: Boolean(aiConfig.apiKey || fallbackTarget),
      model: aiConfig.model,
      fallbackConfigured: Boolean(fallbackTarget),
      fallbackModel: fallbackTarget?.model ?? null,
      translateProvider,
      github: githubCounts,
      news: newsCounts,
      recentFailures,
    });
  });

  app.post('/api/admin/ai/retry-failed', async (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    let rawBody: unknown = {};
    try {
      const text = await c.req.text();
      rawBody = text ? JSON.parse(text) : {};
    } catch {
      return c.json({ error: '请求体格式无效' }, 400);
    }

    const parsed = adminAiRetryBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: '无效的重试目标参数' }, 400);
    }

    const target = parsed.data.target;
    let resetGithub = 0;
    let resetNews = 0;

    if (target === 'all' || target === 'github') {
      const res = db
        .update(githubTrends)
        .set({ aiStatus: 'pending', aiAttempts: 0, aiError: null })
        .where(eq(githubTrends.aiStatus, 'failed'))
        .run();
      resetGithub = res.changes;
    }

    if (target === 'all' || target === 'news') {
      const res = db
        .update(newsItems)
        .set({ aiStatus: 'pending', aiAttempts: 0, aiError: null })
        .where(eq(newsItems.aiStatus, 'failed'))
        .run();
      resetNews = res.changes;
    }

    return c.json({ resetGithub, resetNews });
  });

  app.post('/api/admin/github/:id/reanalyze', async (c) => {
    const authErr = requireAdmin(c);
    if (authErr) return authErr;

    const id = parsePositiveIntId(c.req.param('id'));
    if (!id) {
      return c.json({ error: '无效的项目 ID' }, 400);
    }

    const [updated] = db
      .update(githubTrends)
      .set({
        summaryZh: null,
        worthReason: null,
        analysisJson: null,
        aiStatus: 'pending',
        aiAttempts: 0,
        aiError: null,
        aiAnalyzedAt: null,
      })
      .where(eq(githubTrends.id, id))
      .returning()
      .all();

    if (!updated) {
      return c.json({ error: 'GitHub 热点记录不存在' }, 404);
    }

    forceReanalyzeGithubIds.add(id);

    const immediate = c.req.query('immediate') === '1';
    if (immediate) {
      const fresh = await analyzeSingleGithubTrend(id);
      return c.json({ item: serializeGithubTrendRow(fresh ?? updated) });
    }

    return c.json({ item: serializeGithubTrendRow(updated) });
  });

  // 7. POST /api/sync/:job
  app.post('/api/sync/:job', async (c) => {
    const parsedParam = syncJobParamSchema.safeParse({
      job: c.req.param('job'),
    });
    if (!parsedParam.success) {
      return c.json({ error: '不支持的同步任务类型' }, 400);
    }

    if (!config.adminToken) {
      return c.json({ error: '手动同步未启用（未配置 ADMIN_TOKEN）' }, 503);
    }

    if (!isAdminRequest(c)) {
      return c.json({ error: '未登录或无效的管理员令牌' }, 403);
    }

    try {
      const run =
        parsedParam.data.job === 'news'
          ? await syncNews()
          : parsedParam.data.job === 'github'
            ? await syncGithubTrends()
            : await runAiEnrich();
      return c.json({ run });
    } catch (err) {
      if (err instanceof SyncAlreadyRunningError) {
        return c.json({ error: '同步任务正在运行中' }, 409);
      }
      throw err;
    }
  });

  // Unknown API routes -> 404 JSON
  app.all('/api/*', (c) => c.json({ error: 'Not Found' }, 404));

  // Serve built frontend static assets when apps/web/dist exists
  const indexHtmlPath = path.join(WEB_DIST_DIR, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    const relativeRoot = path
      .relative(process.cwd(), WEB_DIST_DIR)
      .replace(/\\/g, '/');

    app.use(
      '/assets/*',
      serveStatic({
        root: relativeRoot || '.',
        onFound: (_filePath, c) => {
          c.header('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.use(
      '/seasons/*',
      serveStatic({
        root: relativeRoot || '.',
        onFound: (_filePath, c) => {
          c.header('Cache-Control', 'public, max-age=604800');
        },
      }),
    );
    app.get('*', (c) => {
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      c.header('Pragma', 'no-cache');
      return c.html(fs.readFileSync(indexHtmlPath, 'utf-8'));
    });
  } else {
    app.get('/', (c) =>
      c.text('deservehy-hub API is running. Build apps/web to serve the UI.'),
    );
  }

  return app;
}

export const app = createApp();
