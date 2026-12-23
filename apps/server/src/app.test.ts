import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

// Force isolated in-memory SQLite and test token BEFORE loading db/config modules
process.env.DATABASE_URL = ':memory:';
process.env.ADMIN_TOKEN = 'test-admin-secret-2026';
process.env.ENABLE_CRON = 'false';

const { closeDatabase, db } = await import('./db/index.ts');
const { runMigrations } = await import('./db/migrate.ts');
const { runSeed } = await import('./db/seed.ts');
const { githubTrends, newsItems, sources, syncRuns } = await import('./db/schema.ts');
const { createApp } = await import('./app.ts');
const { cleanupOldSyncRuns, startCronJobs } = await import('./cron.ts');
const { eq } = await import('drizzle-orm');

function extractCookie(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'Expected Set-Cookie header');
  const pair = setCookieHeader.split(';')[0];
  assert.ok(pair, 'Expected cookie key=value pair');
  return pair;
}

describe('server API & admin auth', () => {
  before(() => {
    runMigrations();
    runSeed();

    const [firstSource] = db.select().from(sources).limit(1).all();
    assert.ok(firstSource);
    const now = Date.now();
    db.insert(newsItems)
      .values([
        {
          sourceId: firstSource.id,
          region: 'domestic',
          batchDate: '2026-12-22',
          originalUrl: 'https://example.com/1',
          urlHash: 'hash-1',
          title: '100% 纯测试_国内新闻',
          summary: '包含通配符测试摘要',
          publishedAt: now,
          createdAt: now,
        },
        {
          sourceId: firstSource.id,
          region: 'international',
          batchDate: '2026-12-22',
          originalUrl: 'https://example.com/2',
          urlHash: 'hash-2',
          title: '1000 纯测试X国际新闻',
          summary: '不应被 % 或 _ 误匹配',
          publishedAt: now - 1000,
          createdAt: now,
        },
      ])
      .run();
  });

  after(() => {
    closeDatabase();
  });

  it('rejects unauthenticated access to protected admin routes', async () => {
    const app = createApp();

    const sessRes = await app.request('/api/admin/session');
    assert.equal(sessRes.status, 200);
    assert.deepEqual(await sessRes.json(), {
      authenticated: false,
      configured: true,
    });

    for (const url of [
      '/api/admin/sync-runs',
      '/api/admin/sources',
      '/api/admin/projects',
    ]) {
      const res = await app.request(url);
      assert.equal(res.status, 401, `${url} should return 401`);
    }
  });

  it('returns 401 on wrong password and rate-limits after 8 failures', async () => {
    const app = createApp();

    for (let i = 0; i < 8; i += 1) {
      const res = await app.request('/api/admin/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.99',
        },
        body: JSON.stringify({ password: 'wrong-password' }),
      });
      assert.equal(res.status, 401);
    }

    const blocked = await app.request('/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.99',
      },
      body: JSON.stringify({ password: 'test-admin-secret-2026' }),
    });
    assert.equal(blocked.status, 429);
  });

  it('sets HttpOnly SameSite=Lax cookie on login, authorizes admin APIs, and clears on logout', async () => {
    const app = createApp();

    const loginRes = await app.request('/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.10',
      },
      body: JSON.stringify({ password: 'test-admin-secret-2026' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie');
    assert.ok(setCookie?.includes('HttpOnly'));
    assert.ok(setCookie?.includes('SameSite=Lax'));
    const cookieHeader = extractCookie(setCookie);

    const sessionRes = await app.request('/api/admin/session', {
      headers: { Cookie: cookieHeader },
    });
    assert.deepEqual(await sessionRes.json(), {
      authenticated: true,
      configured: true,
    });

    const runsRes = await app.request('/api/admin/sync-runs', {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(runsRes.status, 200);

    const logoutRes = await app.request('/api/admin/logout', {
      method: 'POST',
      headers: { Cookie: cookieHeader },
    });
    assert.equal(logoutRes.status, 200);
    assert.deepEqual(await logoutRes.json(), {
      authenticated: false,
      configured: true,
    });
    const logoutCookie = logoutRes.headers.get('set-cookie') ?? '';
    assert.ok(
      logoutCookie.includes('Max-Age=0') || logoutCookie.includes('Expires='),
      'Logout should expire the session cookie',
    );
  });

  it('manages source enable/disable, fetchLimit, and error clearing', async () => {
    const app = createApp();
    const authHeaders = {
      Authorization: 'Bearer test-admin-secret-2026',
      'Content-Type': 'application/json',
    };

    const listRes = await app.request('/api/admin/sources', {
      headers: authHeaders,
    });
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as {
      items: Array<{ id: number; name: string; isEnabled: boolean }>;
    };
    const bbc = listData.items.find((s) => s.name === 'BBC News World');
    assert.ok(bbc);

    // Seed a simulated error first
    db.update(sources)
      .set({ lastError: 'fetch failed' })
      .where(eq(sources.id, bbc.id))
      .run();

    // Disable BBC, update fetchLimit, clearError
    const patchRes = await app.request(`/api/admin/sources/${bbc.id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({
        isEnabled: false,
        fetchLimit: 12,
        clearError: true,
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchData = (await patchRes.json()) as {
      item: { isEnabled: boolean; fetchLimit: number; lastError: string | null };
    };
    assert.equal(patchData.item.isEnabled, false);
    assert.equal(patchData.item.fetchLimit, 12);
    assert.equal(patchData.item.lastError, null);

    // Public /api/meta should omit disabled source, admin list still includes it
    const metaRes = await app.request('/api/meta');
    const metaData = (await metaRes.json()) as {
      sources: Array<{ id: number }>;
    };
    assert.equal(
      metaData.sources.some((s) => s.id === bbc.id),
      false,
    );

    const adminListAfter = (await (
      await app.request('/api/admin/sources', { headers: authHeaders })
    ).json()) as { items: Array<{ id: number; isEnabled: boolean }> };
    assert.equal(
      adminListAfter.items.find((s) => s.id === bbc.id)?.isEnabled,
      false,
    );

    // Validation & 404 checks
    const invalidRes = await app.request('/api/admin/sources/9999', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ isEnabled: true }),
    });
    assert.equal(invalidRes.status, 404);
  });

  it('supports full admin project CRUD with validation and visibility filtering', async () => {
    const app = createApp();
    const authHeaders = {
      Authorization: 'Bearer test-admin-secret-2026',
      'Content-Type': 'application/json',
    };

    // Reject javascript: URL
    const badUrlRes = await app.request('/api/admin/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        slug: 'bad-link',
        title: 'Bad Link',
        tagline: 'tagline',
        description: 'desc',
        repoUrl: 'javascript:alert(1)',
      }),
    });
    assert.equal(badUrlRes.status, 400);

    // Create project
    const createRes = await app.request('/api/admin/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        slug: 'demo-tool',
        title: 'Demo Tool',
        tagline: '测试项目一句话',
        description: '测试项目说明',
        techStack: ['TypeScript', 'Hono'],
        repoUrl: 'https://github.com/deservehy/demo-tool',
        demoUrl: '',
        sortOrder: 5,
        isVisible: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      item: { id: number; slug: string; demoUrl: string | null; isVisible: boolean };
    };
    assert.equal(created.item.slug, 'demo-tool');
    assert.equal(created.item.demoUrl, null);

    // Duplicate slug -> 409
    const dupRes = await app.request('/api/admin/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        slug: 'demo-tool',
        title: 'Duplicate',
        tagline: 'dup',
        description: 'dup',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Visible in public /api/projects
    const pub1 = (await (await app.request('/api/projects')).json()) as {
      items: Array<{ id: number }>;
    };
    assert.equal(
      pub1.items.some((p) => p.id === created.item.id),
      true,
    );

    // Hide project -> omitted publicly, kept in admin list
    const hideRes = await app.request(`/api/admin/projects/${created.item.id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ isVisible: false, title: 'Demo Tool Hidden' }),
    });
    assert.equal(hideRes.status, 200);

    const pub2 = (await (await app.request('/api/projects')).json()) as {
      items: Array<{ id: number }>;
    };
    assert.equal(
      pub2.items.some((p) => p.id === created.item.id),
      false,
    );

    // Delete & repeat delete -> 404
    const delRes = await app.request(`/api/admin/projects/${created.item.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { deletedId: created.item.id });

    const delAgain = await app.request(`/api/admin/projects/${created.item.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delAgain.status, 404);
  });

  it('filters news by region, caps limit, and escapes SQL LIKE wildcards', async () => {
    const app = createApp();

    const domRes = await app.request('/api/news?region=domestic');
    assert.equal(domRes.status, 200);
    const domData = (await domRes.json()) as {
      items: Array<{ region: string }>;
      total: number;
    };
    assert.equal(domData.total, 1);
    assert.equal(domData.items[0]?.region, 'domestic');

    // Wildcard search for "100% 纯测试_" must match ONLY the literal domestic title
    const kwRes = await app.request(
      `/api/news?q=${encodeURIComponent('100% 纯测试_')}`,
    );
    assert.equal(kwRes.status, 200);
    const kwData = (await kwRes.json()) as {
      items: Array<{ title: string }>;
      total: number;
    };
    assert.equal(kwData.total, 1);
    assert.equal(kwData.items[0]?.title, '100% 纯测试_国内新闻');

    // Limit > 50 should fail Zod validation with 400
    const badLimitRes = await app.request('/api/news?limit=99');
    assert.equal(badLimitRes.status, 400);
  });

  it('starts and stops cron handle cleanly when ENABLE_CRON=false', () => {
    const handle = startCronJobs();
    assert.equal(typeof handle.stop, 'function');
    handle.stop();
  });

  it('serves GET /api/news/:id, GET /api/sources (no secrets), and sourceId filtering', async () => {
    const app = createApp();
    const allSources = db.select().from(sources).all();
    assert.ok(allSources.length >= 2);
    const first = allSources[0]!;
    const second = allSources[1]!;

    // Insert a news item linked to the second source
    const now = Date.now();
    const [inserted] = db
      .insert(newsItems)
      .values({
        sourceId: second.id,
        region: 'domestic',
        batchDate: '2026-12-22',
        originalUrl: 'https://example.com/src2',
        urlHash: 'hash-src2',
        title: '第二信源测试新闻',
        summary: '测试摘要',
        titleEn: 'Second Source Test News',
        summaryEn: 'Test summary',
        publishedAt: now - 2000,
        createdAt: now,
        aiStatus: 'done',
      })
      .returning({ id: newsItems.id })
      .all();
    assert.ok(inserted);

    // Public /api/sources must NOT expose url or lastError
    const srcRes = await app.request('/api/sources');
    assert.equal(srcRes.status, 200);
    const srcData = (await srcRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    assert.ok(srcData.items.length > 0);
    for (const s of srcData.items) {
      assert.deepEqual(Object.keys(s).sort(), ['id', 'name', 'region']);
      assert.equal('url' in s, false);
      assert.equal('lastError' in s, false);
    }

    // Filter by sourceId
    const filterRes = await app.request(`/api/news?sourceId=${second.id}`);
    assert.equal(filterRes.status, 200);
    const filterData = (await filterRes.json()) as {
      items: Array<{ id: number; sourceId: number }>;
      total: number;
    };
    assert.equal(filterData.total, 1);
    assert.equal(filterData.items[0]?.id, inserted.id);
    assert.notEqual(first.id, second.id);

    const badSourceFilter = await app.request('/api/news?sourceId=abc');
    assert.equal(badSourceFilter.status, 400);

    // GET /api/news/:id 200 / 400 / 404
    const detailRes = await app.request(`/api/news/${inserted.id}`);
    assert.equal(detailRes.status, 200);
    const detailData = (await detailRes.json()) as {
      item: { id: number; titleEn: string | null; aiStatus: string };
    };
    assert.equal(detailData.item.id, inserted.id);
    assert.equal(detailData.item.titleEn, 'Second Source Test News');
    assert.equal(detailData.item.aiStatus, 'done');

    assert.equal((await app.request('/api/news/abc')).status, 400);
    assert.equal((await app.request('/api/news/999999')).status, 404);
  });

  it('serves GET /api/github/trends/:id and admin AI status/retry/reanalyze endpoints', async () => {
    const app = createApp();
    const authHeaders = {
      Authorization: 'Bearer test-admin-secret-2026',
      'Content-Type': 'application/json',
    };
    const now = Date.now();
    const [ghRow] = db
      .insert(githubTrends)
      .values({
        batchDate: '2026-12-22',
        rank: 1,
        repoFullName: 'owner/sample-repo',
        repoUrl: 'https://github.com/owner/sample-repo',
        defaultBranch: 'main',
        description: 'Sample repo',
        language: 'TypeScript',
        stars: 120,
        forks: 15,
        topicsJson: '["ai","cli"]',
        createdAt: now,
        summaryZh: '示例仓库中文摘要',
        worthReason: '适合学习',
        analysisJson: JSON.stringify({
          highlights: ['亮点一'],
          tech_stack: ['TypeScript'],
          structure_guide: [{ path: 'src/', desc: '源码目录' }],
          quick_start: 'pnpm dev',
          limitations: null,
        }),
        aiStatus: 'done',
        aiAnalyzedAt: now,
      })
      .returning({ id: githubTrends.id })
      .all();
    assert.ok(ghRow);

    const [failedGh] = db
      .insert(githubTrends)
      .values({
        batchDate: '2026-12-22',
        rank: 2,
        repoFullName: 'owner/failed-repo',
        repoUrl: 'https://github.com/owner/failed-repo',
        description: 'Failed repo',
        stars: 40,
        forks: 2,
        createdAt: now,
        aiStatus: 'failed',
        aiAttempts: 3,
        aiError: 'mock failure',
      })
      .returning({ id: githubTrends.id })
      .all();
    assert.ok(failedGh);

    // Public detail endpoint
    const ghRes = await app.request(`/api/github/trends/${ghRow.id}`);
    assert.equal(ghRes.status, 200);
    const ghData = (await ghRes.json()) as {
      item: {
        id: number;
        summaryZh: string | null;
        analysis: { highlights: string[] } | null;
      };
    };
    assert.equal(ghData.item.summaryZh, '示例仓库中文摘要');
    assert.deepEqual(ghData.item.analysis?.highlights, ['亮点一']);

    assert.equal((await app.request('/api/github/trends/bad')).status, 400);
    assert.equal((await app.request('/api/github/trends/999999')).status, 404);

    // Admin AI status requires auth and must NOT leak apiKey
    assert.equal((await app.request('/api/admin/ai/status')).status, 401);
    const statusRes = await app.request('/api/admin/ai/status', {
      headers: authHeaders,
    });
    assert.equal(statusRes.status, 200);
    const statusText = await statusRes.text();
    const statusData = JSON.parse(statusText) as {
      configured: boolean;
      github: { done: number; failed: number };
      recentFailures: Array<{ id: number; type: string }>;
    };
    assert.equal('apiKey' in statusData, false);
    assert.ok(statusData.github.done >= 1);
    assert.ok(statusData.github.failed >= 1);

    // Retry failed resets failedGh -> pending, attempts=0
    const retryRes = await app.request('/api/admin/ai/retry-failed', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ target: 'github' }),
    });
    assert.equal(retryRes.status, 200);
    const retryData = (await retryRes.json()) as {
      resetGithub: number;
      resetNews: number;
    };
    assert.ok(retryData.resetGithub >= 1);
    const [afterRetry] = db
      .select()
      .from(githubTrends)
      .where(eq(githubTrends.id, failedGh.id))
      .all();
    assert.equal(afterRetry?.aiStatus, 'pending');
    assert.equal(afterRetry?.aiAttempts, 0);

    // Reanalyze clears existing analysis on ghRow
    const reanalyzeRes = await app.request(
      `/api/admin/github/${ghRow.id}/reanalyze`,
      { method: 'POST', headers: authHeaders },
    );
    assert.equal(reanalyzeRes.status, 200);
    const [afterReanalyze] = db
      .select()
      .from(githubTrends)
      .where(eq(githubTrends.id, ghRow.id))
      .all();
    assert.equal(afterReanalyze?.aiStatus, 'pending');
    assert.equal(afterReanalyze?.analysisJson, null);
  });

  it('cleans up sync_runs older than 30 days while keeping at least 50 per job', () => {
    const now = Date.now();
    const fortyDaysAgo = now - 40 * 24 * 60 * 60 * 1000;

    // Insert 55 old rows for 'news'
    db.insert(syncRuns)
      .values(
        Array.from({ length: 55 }, (_, i) => ({
          jobName: 'news' as const,
          status: 'success' as const,
          fetchedCount: 1,
          savedCount: 1,
          startedAt: fortyDaysAgo - i * 1000,
          finishedAt: fortyDaysAgo - i * 1000 + 100,
        })),
      )
      .run();

    const deleted = cleanupOldSyncRuns(now);
    assert.ok(deleted >= 5, `Expected at least 5 deleted, got ${deleted}`);

    const remainingNews = db
      .select()
      .from(syncRuns)
      .where(eq(syncRuns.jobName, 'news'))
      .all();
    assert.equal(remainingNews.length, 50);
  });

  it('validates POST /api/news/translate payload bounds and rejects >10 ids', async () => {
    const app = createApp();

    const tooManyRes = await app.request('/api/news/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        lang: 'en',
      }),
    });
    assert.equal(tooManyRes.status, 400);

    const badLangRes = await app.request('/api/news/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [1], lang: 'jp' }),
    });
    assert.equal(badLangRes.status, 400);
  });

  it('separates GitHub new vs rising boards and supports summaryZh keyword search', async () => {
    const app = createApp();
    const now = Date.now();

    db.insert(githubTrends)
      .values([
        {
          category: 'new',
          batchDate: '2026-12-23',
          rank: 1,
          repoFullName: 'dual/cross-repo',
          repoUrl: 'https://github.com/dual/cross-repo',
          description: 'New cross repo',
          language: 'Rust',
          stars: 500,
          forks: 40,
          createdAt: now,
          summaryZh: '跨榜复用中文检索词',
          aiStatus: 'done',
          analysisJson: JSON.stringify({
            highlights: ['ok'],
            tech_stack: ['Rust'],
            structure_guide: [],
          }),
        },
        {
          category: 'rising',
          batchDate: '2026-12-23',
          rank: 1,
          repoFullName: 'dual/cross-repo',
          repoUrl: 'https://github.com/dual/cross-repo',
          description: 'Rising cross repo',
          language: 'Rust',
          stars: 12000,
          starsDelta: 1850,
          forks: 900,
          createdAt: now,
          aiStatus: 'pending',
        },
      ])
      .run();

    const newRes = await app.request('/api/github/trends?category=new&date=2026-12-23');
    assert.equal(newRes.status, 200);
    const newData = (await newRes.json()) as {
      items: Array<{ category: string; repoFullName: string; starsDelta: number | null }>;
    };
    assert.equal(newData.items.length, 1);
    assert.equal(newData.items[0]?.category, 'new');
    assert.equal(newData.items[0]?.starsDelta, null);

    const risingRes = await app.request('/api/github/trends?category=rising&date=2026-12-23');
    assert.equal(risingRes.status, 200);
    const risingData = (await risingRes.json()) as {
      items: Array<{ category: string; repoFullName: string; starsDelta: number | null }>;
    };
    assert.equal(risingData.items.length, 1);
    assert.equal(risingData.items[0]?.category, 'rising');
    assert.equal(risingData.items[0]?.starsDelta, 1850);

    // Search by Chinese summaryZh keyword
    const zhSearch = await app.request(
      `/api/github/trends?category=new&date=2026-12-23&q=${encodeURIComponent('跨榜复用')}`,
    );
    assert.equal(zhSearch.status, 200);
    const zhData = (await zhSearch.json()) as { items: Array<{ repoFullName: string }> };
    assert.equal(zhData.items.length, 1);
    assert.equal(zhData.items[0]?.repoFullName, 'dual/cross-repo');
  });
});
