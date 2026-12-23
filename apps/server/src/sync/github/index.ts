import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../../config.ts';
import { db } from '../../db/index.ts';
import { githubTrends } from '../../db/schema.ts';
import { runSyncJob } from '../runner.ts';
import {
  fetchTextWithLimit,
  formatBatchDate,
  formatErrorMessage,
  parseTimestampMs,
  truncateText,
} from '../utils.ts';
import { fetchGithubTrendingWeekly } from './trending.ts';

const githubSearchResponseSchema = z.object({
  items: z.array(
    z.object({
      full_name: z.string(),
      html_url: z.string(),
      default_branch: z.string().nullable().optional(),
      description: z.string().nullable().optional(),
      language: z.string().nullable().optional(),
      stargazers_count: z.number().int().nonnegative(),
      forks_count: z.number().int().nonnegative(),
      license: z
        .object({
          spdx_id: z.string().nullable().optional(),
          name: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
      topics: z.array(z.string()).optional(),
      pushed_at: z.string().nullable().optional(),
    }),
  ),
});

async function fetchNewReposBoard(now: number, batchDate: string) {
  const sevenDaysAgo = new Date(now - 7 * 24 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);

  const query = `created:>=${sevenDaysAgo} stars:>=30 archived:false fork:false`;
  const endpoint = new URL('https://api.github.com/search/repositories');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('sort', 'stars');
  endpoint.searchParams.set('order', 'desc');
  endpoint.searchParams.set('per_page', '15');

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'personal-hub-bot/1.0',
  };
  if (config.githubToken) {
    headers.Authorization = `Bearer ${config.githubToken}`;
  }

  const { text, headers: respHeaders } = await fetchTextWithLimit(
    endpoint.toString(),
    { headers },
  );

  const rateRemaining = respHeaders.get('x-ratelimit-remaining');
  console.log(
    `[sync:github:new] Response received (X-RateLimit-Remaining: ${rateRemaining ?? 'unknown'})`,
  );

  const parsed = githubSearchResponseSchema.parse(JSON.parse(text));
  const filtered = parsed.items
    .filter((repo) => Boolean(repo.description?.trim()))
    .slice(0, 10);

  let savedCount = 0;
  for (let i = 0; i < filtered.length; i++) {
    const repo = filtered[i]!;
    const rank = i + 1;
    const licenseRaw = repo.license?.spdx_id ?? repo.license?.name ?? null;
    const license =
      licenseRaw && licenseRaw.toUpperCase() !== 'NOASSERTION'
        ? licenseRaw
        : null;

    db.insert(githubTrends)
      .values({
        category: 'new',
        batchDate,
        rank,
        repoFullName: repo.full_name,
        repoUrl: repo.html_url,
        defaultBranch: repo.default_branch ?? null,
        description: truncateText(repo.description, 300),
        language: repo.language ?? null,
        stars: repo.stargazers_count,
        starsDelta: null,
        forks: repo.forks_count,
        license,
        topicsJson: JSON.stringify((repo.topics ?? []).slice(0, 10)),
        pushedAt: repo.pushed_at ? parseTimestampMs(repo.pushed_at, now) : null,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: [
          githubTrends.category,
          githubTrends.repoFullName,
          githubTrends.batchDate,
        ],
        set: {
          rank: sql`excluded.rank`,
          repoUrl: sql`excluded.repo_url`,
          defaultBranch: sql`COALESCE(excluded.default_branch, ${githubTrends.defaultBranch})`,
          description: sql`excluded.description`,
          language: sql`excluded.language`,
          stars: sql`excluded.stars`,
          forks: sql`excluded.forks`,
          license: sql`excluded.license`,
          topicsJson: sql`excluded.topics_json`,
          pushedAt: sql`excluded.pushed_at`,
        },
      })
      .run();

    savedCount++;
  }

  return {
    fetchedCount: parsed.items.length,
    savedCount,
    rateLimitRemaining:
      rateRemaining !== null ? Number(rateRemaining) || rateRemaining : null,
  };
}

async function fetchRisingReposBoard(now: number, batchDate: string) {
  const repos = await fetchGithubTrendingWeekly({ limit: 10 });
  let savedCount = 0;

  for (let i = 0; i < repos.length; i++) {
    const repo = repos[i]!;
    const rank = i + 1;

    db.insert(githubTrends)
      .values({
        category: 'rising',
        batchDate,
        rank,
        repoFullName: repo.repoFullName,
        repoUrl: repo.repoUrl,
        defaultBranch: null,
        description: repo.description,
        language: repo.language,
        stars: repo.stars,
        starsDelta: repo.starsDelta,
        forks: repo.forks,
        license: null,
        topicsJson: '[]',
        pushedAt: null,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: [
          githubTrends.category,
          githubTrends.repoFullName,
          githubTrends.batchDate,
        ],
        set: {
          rank: sql`excluded.rank`,
          repoUrl: sql`excluded.repo_url`,
          description: sql`COALESCE(excluded.description, ${githubTrends.description})`,
          language: sql`COALESCE(excluded.language, ${githubTrends.language})`,
          stars: sql`excluded.stars`,
          starsDelta: sql`excluded.stars_delta`,
          forks: sql`excluded.forks`,
        },
      })
      .run();

    savedCount++;
  }

  console.log(
    `[sync:github:rising] Parsed and saved ${savedCount} weekly trending repos`,
  );

  return {
    fetchedCount: repos.length,
    savedCount,
  };
}

export async function syncGithubTrends() {
  return runSyncJob('github', async () => {
    const now = Date.now();
    const batchDate = formatBatchDate(now);

    const [newOutcome, risingOutcome] = await Promise.allSettled([
      fetchNewReposBoard(now, batchDate),
      fetchRisingReposBoard(now, batchDate),
    ]);

    let fetchedCount = 0;
    let savedCount = 0;
    let newSaved = 0;
    let risingSaved = 0;
    let rateLimitRemaining: number | string | null = null;
    const errors: string[] = [];

    if (newOutcome.status === 'fulfilled') {
      fetchedCount += newOutcome.value.fetchedCount;
      savedCount += newOutcome.value.savedCount;
      newSaved = newOutcome.value.savedCount;
      rateLimitRemaining = newOutcome.value.rateLimitRemaining;
    } else {
      const msg = formatErrorMessage(newOutcome.reason, 300);
      console.error(`[sync:github:new] Failed: ${msg}`);
      errors.push(`新项目榜: ${msg}`);
    }

    if (risingOutcome.status === 'fulfilled') {
      fetchedCount += risingOutcome.value.fetchedCount;
      savedCount += risingOutcome.value.savedCount;
      risingSaved = risingOutcome.value.savedCount;
    } else {
      const msg = formatErrorMessage(risingOutcome.reason, 300);
      console.error(`[sync:github:rising] Failed: ${msg}`);
      errors.push(`近期爆火榜: ${msg}`);
    }

    let status: 'success' | 'partial' | 'failed' = 'success';
    if (errors.length === 2) {
      status = 'failed';
    } else if (errors.length === 1) {
      status = 'partial';
    }

    const meta: Record<string, unknown> = { newSaved, risingSaved };
    if (rateLimitRemaining !== null) {
      meta.rateLimitRemaining = rateLimitRemaining;
    }

    return {
      status,
      fetchedCount,
      savedCount,
      errorMsg: errors.length > 0 ? errors.join('; ') : null,
      metaJson: JSON.stringify(meta),
    };
  });
}
