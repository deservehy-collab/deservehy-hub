import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { z } from 'zod';

process.env.DATABASE_URL = ':memory:';
process.env.ADMIN_TOKEN = 'test-secret';
process.env.ENABLE_CRON = 'false';
process.env.BAIDU_TRANSLATE_APPID = '';
process.env.BAIDU_TRANSLATE_KEY = '';
process.env.AI_API_KEY = '';
process.env.AI_FALLBACK_API_KEY = '';

const { closeDatabase, db } = await import('../db/index.ts');
const { runMigrations } = await import('../db/migrate.ts');
const { runSeed } = await import('../db/seed.ts');
const { githubTrends, newsItems, sources } = await import('../db/schema.ts');
const { eq } = await import('drizzle-orm');
const { translateNewsWithBaidu } = await import('./baidu-translate.ts');
const { callAiJson, extractJsonText, resolveFallbackTarget } = await import('./client.ts');
const { runAiEnrich, translateNewsItemsOnDemand } = await import('./enrich.ts');
const { fetchTextWithLimit } = await import('../sync/utils.ts');
const { parseGithubTrendingHtml } = await import('../sync/github/trending.ts');

function mockChatResponse(content: string, status = 200): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('AI client, retry & enrich pipeline', () => {
  before(() => {
    runMigrations();
    runSeed();
  });

  after(() => {
    closeDatabase();
  });

  it('strips markdown json fences and validates Zod schema cleanly', async () => {
    const raw = '```json\n{"title_zh":"测试标题","summary_zh":null}\n```';
    assert.equal(extractJsonText(raw), '{"title_zh":"测试标题","summary_zh":null}');

    const schema = z.object({
      title_zh: z.string(),
      summary_zh: z.string().nullable(),
    });

    const result = await callAiJson({
      messages: [{ role: 'user', content: 'hi' }],
      schema,
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: 'fake-key-for-test',
        model: 'glm-4.7-flash',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 5,
      },
      retryDelayMs: 0,
      fetchImpl: async () => mockChatResponse(raw),
    });

    assert.equal(result.title_zh, '测试标题');
    assert.equal(result.summary_zh, null);
  });

  it('falls back when response_format is unsupported and scrubs apiKey from errors', async () => {
    const seenPayloads: Array<Record<string, unknown>> = [];
    const schema = z.object({ ok: z.boolean() });

    const res = await callAiJson({
      messages: [{ role: 'user', content: 'test' }],
      schema,
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: 'super-secret-key-xyz',
        model: 'glm-4.7-flash',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 5,
      },
      retryDelayMs: 0,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        seenPayloads.push(body);
        if (seenPayloads.length === 1) {
          return new Response(
            JSON.stringify({ error: { message: 'unsupported response_format' } }),
            { status: 400, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return mockChatResponse('{"ok": true}');
      },
    });
    assert.equal(res.ok, true);
    assert.equal('response_format' in seenPayloads[0]!, true);
    assert.equal('response_format' in seenPayloads[1]!, false);

    // Ensure apiKey is scrubbed from thrown error messages
    await assert.rejects(
      () =>
        callAiJson({
          messages: [{ role: 'user', content: 'fail' }],
          schema,
          configOverride: {
            baseUrl: 'https://mock.local/v4',
            apiKey: 'super-secret-key-xyz',
            model: 'glm-4.7-flash',
            concurrency: 1,
            requestIntervalMs: 0,
            batchLimit: 5,
          },
          retryDelayMs: 0,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                error: { message: 'bad key super-secret-key-xyz rejected' },
              }),
              { status: 401, headers: { 'Content-Type': 'application/json' } },
            ),
        }),
      (err: Error) => {
        assert.equal(err.message.includes('super-secret-key-xyz'), false);
        assert.equal(err.message.includes('[REDACTED]'), true);
        return true;
      },
    );
  });

  it('retries once on 5xx in fetchTextWithLimit and does not retry on 404', async () => {
    let calls500 = 0;
    const okRes = await fetchTextWithLimit('https://mock.local/retry', {
      retryDelayMs: 0,
      retries: 1,
      fetchImpl: async () => {
        calls500++;
        if (calls500 === 1) {
          return new Response('err', { status: 503, statusText: 'Unavailable' });
        }
        return new Response('recovered', { status: 200 });
      },
    });
    assert.equal(calls500, 2);
    assert.equal(okRes.text, 'recovered');

    let calls404 = 0;
    await assert.rejects(() =>
      fetchTextWithLimit('https://mock.local/missing', {
        retryDelayMs: 0,
        retries: 1,
        fetchImpl: async () => {
          calls404++;
          return new Response('missing', { status: 404, statusText: 'Not Found' });
        },
      }),
    );
    assert.equal(calls404, 1);
  });

  it('skips safely when AI_API_KEY is empty', async () => {
    const run = await runAiEnrich({
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: '',
        model: 'glm-4.7-flash',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 5,
      },
    });
    assert.equal(run.status, 'success');
    assert.equal(run.errorMsg, null);
    const meta = JSON.parse(run.metaJson ?? '{}') as { skipped?: boolean };
    assert.equal(meta.skipped, true);
  });

  it('reuses existing done GitHub analysis and translates news via Baidu without calling LLM for news', async () => {
    const now = Date.now();
    const [src] = db.select().from(sources).limit(1).all();
    assert.ok(src);

    // Existing done record for repo reuse
    db.insert(githubTrends)
      .values({
        batchDate: '2026-12-21',
        rank: 1,
        repoFullName: 'acme/reusable',
        repoUrl: 'https://github.com/acme/reusable',
        defaultBranch: 'main',
        description: 'Reusable repo',
        stars: 200,
        forks: 20,
        createdAt: now - 86_400_000,
        summaryZh: '可复用的中文摘要',
        worthReason: '值得复用',
        analysisJson: JSON.stringify({
          highlights: ['复用亮点'],
          tech_stack: ['Rust'],
          structure_guide: [{ path: 'src/', desc: '核心代码' }],
        }),
        aiStatus: 'done',
        aiAnalyzedAt: now - 86_400_000,
      })
      .run();

    // Pending duplicate repo on newer batchDate
    const [dupPending] = db
      .insert(githubTrends)
      .values({
        batchDate: '2026-12-22',
        rank: 1,
        repoFullName: 'acme/reusable',
        repoUrl: 'https://github.com/acme/reusable',
        description: 'Reusable repo',
        stars: 250,
        forks: 25,
        createdAt: now,
        aiStatus: 'pending',
      })
      .returning({ id: githubTrends.id })
      .all();
    assert.ok(dupPending);

    // International news with empty summary -> summaryZh must stay null
    const [intlNews] = db
      .insert(newsItems)
      .values({
        sourceId: src.id,
        region: 'international',
        batchDate: '2026-12-22',
        originalUrl: 'https://example.com/intl-ai',
        urlHash: 'ai-hash-intl',
        title: 'SQLite 4 preview released',
        summary: null,
        publishedAt: now,
        createdAt: now,
        aiStatus: 'pending',
      })
      .returning({ id: newsItems.id })
      .all();
    assert.ok(intlNews);

    // Domestic news with summary -> translated to English via Baidu
    const [domNews] = db
      .insert(newsItems)
      .values({
        sourceId: src.id,
        region: 'domestic',
        batchDate: '2026-12-22',
        originalUrl: 'https://example.com/dom-ai',
        urlHash: 'ai-hash-dom',
        title: '国产开源框架发布新版本',
        summary: '显著降低内存占用。',
        publishedAt: now - 1000,
        createdAt: now,
        aiStatus: 'pending',
      })
      .returning({ id: newsItems.id })
      .all();
    assert.ok(domNews);

    let llmCallCount = 0;
    let baiduCallCount = 0;
    let githubFetchCount = 0;

    const run = await runAiEnrich({
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: 'mock-key',
        model: 'deepseek-flash',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 10,
      },
      translateConfigOverride: {
        baiduAppId: 'mock-app',
        baiduKey: 'mock-baidu-key',
        baiduMode: 'ai',
      },
      intervalMs: 0,
      retryDelayMs: 0,
      githubFetcher: async () => {
        githubFetchCount++;
        return {
          defaultBranch: 'main',
          readme: 'hi',
          treePaths: [],
          manifestName: null,
          manifestContent: null,
        };
      },
      fetchImpl: async (url, init) => {
        if (!String(url).includes('fanyi-api.baidu.com')) {
          llmCallCount++;
          throw new Error('LLM should not be called for news or reused GitHub');
        }
        baiduCallCount++;
        const payload = JSON.parse(String(init?.body)) as { q: string };
        if (payload.q.includes('SQLite 4 preview')) {
          return new Response(
            JSON.stringify({
              trans_result: [{ dst: 'SQLite 4 预览版发布' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            trans_result: [
              { dst: 'Open-source framework releases new version' },
              { dst: 'Significantly reduces memory usage.' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    assert.equal(run.status, 'success');
    assert.equal(githubFetchCount, 0, 'Reuse hit should skip GitHub API fetch');
    assert.equal(llmCallCount, 0, 'LLM must never be called for news translation');
    assert.equal(baiduCallCount, 2, 'Only 2 news items should call Baidu');

    const meta = JSON.parse(run.metaJson ?? '{}') as {
      successCount: number;
      reusedCount: number;
      failedCount: number;
    };
    assert.equal(meta.reusedCount, 1);
    assert.equal(meta.successCount, 2);
    assert.equal(meta.failedCount, 0);

    const [dupAfter] = db
      .select()
      .from(githubTrends)
      .where(eq(githubTrends.id, dupPending.id))
      .all();
    assert.equal(dupAfter?.aiStatus, 'done');
    assert.equal(dupAfter?.summaryZh, '可复用的中文摘要');

    const [intlAfter] = db
      .select()
      .from(newsItems)
      .where(eq(newsItems.id, intlNews.id))
      .all();
    assert.equal(intlAfter?.titleZh, 'SQLite 4 预览版发布');
    assert.equal(intlAfter?.summaryZh, null);

    const [domAfter] = db
      .select()
      .from(newsItems)
      .where(eq(newsItems.id, domNews.id))
      .all();
    assert.equal(domAfter?.titleEn, 'Open-source framework releases new version');
    assert.equal(domAfter?.summaryEn, 'Significantly reduces memory usage.');
  });

  it('marks item as failed after 3 attempts and never spends LLM on news when Baidu is unconfigured', async () => {
    const now = Date.now();
    const [src] = db.select().from(sources).limit(1).all();
    assert.ok(src);

    const [failing] = db
      .insert(newsItems)
      .values({
        sourceId: src.id,
        region: 'international',
        batchDate: '2026-12-22',
        originalUrl: 'https://example.com/always-fail',
        urlHash: 'ai-hash-fail-3',
        title: 'Always fail item',
        summary: null,
        publishedAt: now,
        createdAt: now,
        aiStatus: 'pending',
        aiAttempts: 0,
      })
      .returning({ id: newsItems.id })
      .all();
    assert.ok(failing);

    // Without Baidu configured, LLM key alone must NOT touch pending news
    const llmOnlyRun = await runAiEnrich({
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: 'mock-deepseek-key',
        model: 'deepseek-flash',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 5,
      },
      translateConfigOverride: {
        baiduAppId: '',
        baiduKey: '',
        baiduMode: 'ai',
      },
      intervalMs: 0,
      retryDelayMs: 0,
      fetchImpl: async () => {
        throw new Error('Should not call LLM for news');
      },
    });
    assert.equal(llmOnlyRun.fetchedCount, 0);

    // With Baidu configured and failing 3 times -> status becomes failed
    const deps = {
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: '',
        model: 'deepseek-flash',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 5,
      },
      translateConfigOverride: {
        baiduAppId: 'mock-app',
        baiduKey: 'mock-baidu-key',
        baiduMode: 'ai' as const,
      },
      intervalMs: 0,
      retryDelayMs: 0,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error_code: '54001', error_msg: 'bad sign' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    };

    await runAiEnrich(deps);
    let [row] = db.select().from(newsItems).where(eq(newsItems.id, failing.id)).all();
    assert.equal(row?.aiStatus, 'pending');
    assert.equal(row?.aiAttempts, 1);

    await runAiEnrich(deps);
    [row] = db.select().from(newsItems).where(eq(newsItems.id, failing.id)).all();
    assert.equal(row?.aiStatus, 'pending');
    assert.equal(row?.aiAttempts, 2);

    const thirdRun = await runAiEnrich(deps);
    assert.equal(thirdRun.status, 'failed');
    [row] = db.select().from(newsItems).where(eq(newsItems.id, failing.id)).all();
    assert.equal(row?.aiStatus, 'failed');
    assert.equal(row?.aiAttempts, 3);

    // 4th run should not pick it up anymore
    const fourthRun = await runAiEnrich(deps);
    assert.equal(fourthRun.fetchedCount, 0);
  });

  it('translates single-line and two-line news with Baidu AI mode and scrubs secrets', async () => {
    const baiduCfg = {
      baiduAppId: 'test-appid-123',
      baiduKey: 'baidu-secret-token-xyz',
      baiduMode: 'ai' as const,
    };

    // Single-line (summary=null) must keep summary null
    const single = await translateNewsWithBaidu({
      title: 'Hello\nWorld',
      summary: null,
      from: 'en',
      to: 'zh',
      configOverride: baiduCfg,
      retryDelayMs: 0,
      fetchImpl: async (url, init) => {
        assert.equal(String(url), 'https://fanyi-api.baidu.com/ait/api/aiTextTranslate');
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer baidu-secret-token-xyz');
        const body = JSON.parse(String(init?.body)) as { appid: string; q: string };
        assert.equal(body.appid, 'test-appid-123');
        assert.equal(body.q, 'Hello World');
        return new Response(
          JSON.stringify({
            from: 'en',
            to: 'zh',
            trans_result: [{ src: 'Hello World', dst: '你好世界' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    assert.deepEqual(single, { title: '你好世界', summary: null });

    // Two-line translates both title and summary
    const multi = await translateNewsWithBaidu({
      title: '国内新闻标题',
      summary: '第一句摘要。\n第二句摘要。',
      from: 'zh',
      to: 'en',
      configOverride: baiduCfg,
      retryDelayMs: 0,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { q: string };
        assert.equal(body.q, '国内新闻标题\n第一句摘要。 第二句摘要。');
        return new Response(
          JSON.stringify({
            from: 'zh',
            to: 'en',
            trans_result: [
              { src: '国内新闻标题', dst: 'Domestic headline' },
              { src: '第一句摘要。 第二句摘要。', dst: 'First sentence. Second sentence.' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    assert.deepEqual(multi, {
      title: 'Domestic headline',
      summary: 'First sentence. Second sentence.',
    });

    // Secret must be scrubbed from error messages
    await assert.rejects(
      () =>
        translateNewsWithBaidu({
          title: 'Test',
          summary: null,
          from: 'en',
          to: 'zh',
          configOverride: baiduCfg,
          retryDelayMs: 0,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                error_code: '54001',
                error_msg: 'invalid key baidu-secret-token-xyz',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        }),
      (err: Error) => {
        assert.equal(err.message.includes('baidu-secret-token-xyz'), false);
        assert.equal(err.message.includes('[REDACTED]'), true);
        return true;
      },
    );
  });

  it('disables thinking on both providers, switches to optional DeepSeek fallback on 429/timeout, and skips fallback without key', async () => {
    const schema = z.object({ ok: z.boolean() });

    // 1. Without fallbackApiKey pointing to a different baseUrl, resolveFallbackTarget returns null
    const disabledTarget = resolveFallbackTarget({
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      apiKey: 'fake-zhipu-key',
      model: 'glm-4.7-flash',
      fallbackBaseUrl: 'https://api.deepseek.com/v1',
      fallbackApiKey: '',
      fallbackModel: 'deepseek-flash',
      concurrency: 2,
      requestIntervalMs: 0,
      batchLimit: 5,
    });
    assert.equal(disabledTarget, null);

    // 2. With fallbackApiKey configured, 429 on Zhipu immediately switches to DeepSeek with thinking disabled on both
    const seen: Array<{ url: string; auth: string; model: string; thinking?: unknown }> = [];
    const res = await callAiJson({
      messages: [{ role: 'user', content: 'hi' }],
      schema,
      configOverride: {
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        apiKey: 'fake-zhipu-key',
        model: 'glm-4.7-flash',
        fallbackBaseUrl: 'https://api.deepseek.com/v1',
        fallbackApiKey: 'fake-deepseek-key',
        fallbackModel: 'deepseek-flash',
        concurrency: 2,
        requestIntervalMs: 0,
        batchLimit: 5,
      },
      retryDelayMs: 0,
      fetchImpl: async (url, init) => {
        const headers = init?.headers as Record<string, string>;
        const body = JSON.parse(String(init?.body)) as {
          model: string;
          thinking?: unknown;
        };
        seen.push({
          url: String(url),
          auth: headers.Authorization ?? '',
          model: body.model,
          thinking: body.thinking,
        });
        if (String(url).includes('bigmodel.cn')) {
          return new Response(
            JSON.stringify({ error: { code: '1305', message: 'rate limited' } }),
            { status: 429, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return mockChatResponse('{"ok": true}');
      },
    });

    assert.equal(res.ok, true);
    assert.equal(seen.length, 2);
    assert.deepEqual(seen[0], {
      url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      auth: 'Bearer fake-zhipu-key',
      model: 'glm-4.7-flash',
      thinking: { type: 'disabled' },
    });
    assert.deepEqual(seen[1], {
      url: 'https://api.deepseek.com/v1/chat/completions',
      auth: 'Bearer fake-deepseek-key',
      model: 'deepseek-flash',
      thinking: { type: 'disabled' },
    });

    // 3. Timeout/network failure on primary also falls back and scrubs fallback secret from error
    await assert.rejects(
      () =>
        callAiJson({
          messages: [{ role: 'user', content: 'hi' }],
          schema,
          configOverride: {
            baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
            apiKey: 'fake-zhipu-key',
            model: 'glm-4.7-flash',
            fallbackBaseUrl: 'https://api.deepseek.com/v1',
            fallbackApiKey: 'secret-ds-token-999',
            fallbackModel: 'deepseek-flash',
            concurrency: 2,
            requestIntervalMs: 0,
            batchLimit: 5,
          },
          retryDelayMs: 0,
          fetchImpl: async (url) => {
            if (String(url).includes('bigmodel.cn')) {
              throw new DOMException('timeout', 'TimeoutError');
            }
            return new Response(
              JSON.stringify({
                error: { message: 'bad fallback key secret-ds-token-999' },
              }),
              { status: 401, headers: { 'Content-Type': 'application/json' } },
            );
          },
        }),
      (err: Error) => {
        assert.equal(err.message.includes('secret-ds-token-999'), false);
        assert.equal(err.message.includes('[REDACTED]'), true);
        return true;
      },
    );
  });

  it('balances batch quota across github, international, and domestic items and supports Baidu-only mode', async () => {
    const now = Date.now();
    const [src] = db.select().from(sources).limit(1).all();
    assert.ok(src);

    // Clear tables for deterministic quota assertion
    db.delete(githubTrends).run();
    db.delete(newsItems).run();

    for (let i = 1; i <= 5; i++) {
      db.insert(githubTrends)
        .values({
          batchDate: '2026-12-23',
          rank: i,
          repoFullName: `quota/repo-${i}`,
          repoUrl: `https://github.com/quota/repo-${i}`,
          description: `Repo ${i}`,
          stars: 100 - i,
          forks: 5,
          createdAt: now,
          aiStatus: 'pending',
        })
        .run();

      db.insert(newsItems)
        .values({
          sourceId: src.id,
          region: 'international',
          batchDate: '2026-12-23',
          originalUrl: `https://example.com/q-intl-${i}`,
          urlHash: `q-intl-${i}`,
          title: `Intl ${i}`,
          summary: null,
          publishedAt: now - i * 1000,
          createdAt: now,
          aiStatus: 'pending',
        })
        .run();

      db.insert(newsItems)
        .values({
          sourceId: src.id,
          region: 'domestic',
          batchDate: '2026-12-23',
          originalUrl: `https://example.com/q-dom-${i}`,
          urlHash: `q-dom-${i}`,
          title: `国内 ${i}`,
          summary: null,
          publishedAt: now - i * 1000,
          createdAt: now,
          aiStatus: 'pending',
        })
        .run();
    }

    // 1. Balanced quota with both LLM and Baidu (batchLimit=6 -> 2 GH + 2 intl + 2 dom)
    const runBoth = await runAiEnrich({
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: 'mock-glm-key',
        model: 'glm-4.7-flash',
        fallbackModel: 'glm-4-flash-250414',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 6,
      },
      translateConfigOverride: {
        baiduAppId: 'mock-app',
        baiduKey: 'mock-baidu-key',
        baiduMode: 'ai',
      },
      intervalMs: 0,
      retryDelayMs: 0,
      githubFetcher: async () => ({
        defaultBranch: 'main',
        readme: 'demo',
        treePaths: ['src/'],
        manifestName: null,
        manifestContent: null,
      }),
      fetchImpl: async (url) => {
        if (String(url).includes('fanyi-api.baidu.com')) {
          return new Response(
            JSON.stringify({ trans_result: [{ dst: 'Translated text' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return mockChatResponse(
          JSON.stringify({
            summary_zh: '中文简介',
            worth_reason: '值得看',
            analysis: {
              highlights: ['亮点'],
              tech_stack: ['TS'],
              structure_guide: [{ path: 'src/', desc: '源码' }],
            },
          }),
        );
      },
    });
    assert.equal(runBoth.status, 'success');
    const metaBoth = JSON.parse(runBoth.metaJson ?? '{}') as {
      githubDone: number;
      newsDone: number;
      translateProvider: string;
    };
    assert.equal(metaBoth.translateProvider, 'baidu');
    assert.equal(metaBoth.githubDone, 2);
    assert.equal(metaBoth.newsDone, 4);

    // 2. Baidu-only mode (AI_API_KEY='') skips GitHub and still translates remaining news
    const runBaiduOnly = await runAiEnrich({
      configOverride: {
        baseUrl: 'https://mock.local/v4',
        apiKey: '',
        model: 'glm-4.7-flash',
        concurrency: 1,
        requestIntervalMs: 0,
        batchLimit: 4,
      },
      translateConfigOverride: {
        baiduAppId: 'mock-app',
        baiduKey: 'mock-baidu-key',
        baiduMode: 'ai',
      },
      intervalMs: 0,
      retryDelayMs: 0,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ trans_result: [{ dst: 'Baidu only' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    assert.equal(runBaiduOnly.status, 'success');
    const metaBaiduOnly = JSON.parse(runBaiduOnly.metaJson ?? '{}') as {
      githubDone: number;
      newsDone: number;
      translateProvider: string;
    };
    assert.equal(metaBaiduOnly.translateProvider, 'baidu');
    assert.equal(metaBaiduOnly.githubDone, 0);
    assert.equal(metaBaiduOnly.newsDone, 4);
  });

  it('translates news on demand via Baidu and hits SQLite cache on repeat calls', async () => {
    const now = Date.now();
    const [src] = db.select().from(sources).limit(1).all();
    assert.ok(src);

    const [row] = db
      .insert(newsItems)
      .values({
        sourceId: src.id,
        region: 'domestic',
        batchDate: '2026-12-23',
        originalUrl: 'https://example.com/ondemand-1',
        urlHash: 'ondemand-hash-1',
        title: '即时翻译测试标题',
        summary: '即时翻译测试摘要',
        publishedAt: now,
        createdAt: now,
        aiStatus: 'pending',
      })
      .returning({ id: newsItems.id })
      .all();
    assert.ok(row);

    let fetchCalls = 0;
    const deps = {
      translateConfigOverride: {
        baiduAppId: 'mock-app',
        baiduKey: 'mock-baidu-key',
        baiduMode: 'ai' as const,
      },
      retryDelayMs: 0,
      fetchImpl: async () => {
        fetchCalls++;
        return new Response(
          JSON.stringify({
            trans_result: [
              { dst: 'Instant translation test title' },
              { dst: 'Instant translation test summary' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    };

    const first = await translateNewsItemsOnDemand([row.id], 'en', deps);
    assert.equal(first.configured, true);
    assert.equal(first.translatedCount, 1);
    assert.equal(fetchCalls, 1);

    // Second call must hit SQLite cache and NOT call Baidu API again
    const second = await translateNewsItemsOnDemand([row.id], 'en', deps);
    assert.equal(second.configured, true);
    assert.equal(second.translatedCount, 0);
    assert.equal(fetchCalls, 1);

    const [saved] = db
      .select()
      .from(newsItems)
      .where(eq(newsItems.id, row.id))
      .all();
    assert.equal(saved?.titleEn, 'Instant translation test title');
    assert.equal(saved?.summaryEn, 'Instant translation test summary');
  });

  it('parses GitHub Trending weekly HTML accurately including missing optional fields', () => {
    const sampleHtml = `
      <article class="Box-row">
        <h2 class="h3 lh-condensed">
          <a href="/Leonxlnx/cinetic">Leonxlnx / cinetic</a>
        </h2>
        <p class="col-9 color-fg-muted my-1">
          Cinematic launch films &amp; motion design from code.
        </p>
        <div class="f6">
          <span itemprop="programmingLanguage">TypeScript</span>
          <a href="/Leonxlnx/cinetic/stargazers">11,153</a>
          <a href="/Leonxlnx/cinetic/forks">686</a>
          <span>8,028 stars this week</span>
        </div>
      </article>
      <article class="Box-row">
        <h2 class="h3 lh-condensed">
          <a href="/owner/minimal-repo">owner / minimal-repo</a>
        </h2>
        <div class="f6">
          <a href="/owner/minimal-repo/stargazers">420</a>
          <a href="/owner/minimal-repo/forks">12</a>
          <span>95 stars today</span>
        </div>
      </article>
    `;

    const parsed = parseGithubTrendingHtml(sampleHtml, 10);
    assert.equal(parsed.length, 2);
    assert.deepEqual(parsed[0], {
      repoFullName: 'Leonxlnx/cinetic',
      repoUrl: 'https://github.com/Leonxlnx/cinetic',
      description: 'Cinematic launch films & motion design from code.',
      language: 'TypeScript',
      stars: 11153,
      forks: 686,
      starsDelta: 8028,
    });
    assert.deepEqual(parsed[1], {
      repoFullName: 'owner/minimal-repo',
      repoUrl: 'https://github.com/owner/minimal-repo',
      description: null,
      language: null,
      stars: 420,
      forks: 12,
      starsDelta: 95,
    });
  });
});
