import fs from 'node:fs';
import path from 'node:path';
import {
  githubAnalysisSchema,
  type GithubAnalysis,
  type GithubTrend,
  type MetaResponse,
  type NewsItem,
  type Project,
  type PublicSource,
} from '@hub/shared';
import { and, asc, desc, eq, inArray, isNotNull, notInArray } from 'drizzle-orm';
import { runAiEnrich } from '../ai/enrich.ts';
import { REPO_ROOT } from '../config.ts';
import { closeDatabase, db } from '../db/index.ts';
import { runMigrations } from '../db/migrate.ts';
import {
  githubTrends,
  newsItems,
  projects,
  sources,
  syncRuns,
} from '../db/schema.ts';
import { runSeed } from '../db/seed.ts';
import { syncGithubTrends } from './github/index.ts';
import { syncNews } from './news/index.ts';

const OUTPUT_DIR = path.resolve(REPO_ROOT, 'apps/web/public/static-data');
const PREV_DATA_DIR = process.env.PREV_STATIC_DATA_DIR
  ? path.resolve(REPO_ROOT, process.env.PREV_STATIC_DATA_DIR)
  : OUTPUT_DIR;
const PROJECTS_CONFIG_PATH = path.resolve(REPO_ROOT, 'config/projects.json');
const KEEP_DAYS = 14;
const MAX_NEWS_EXPORT = 300;
const shouldSync = process.argv.includes('--sync');

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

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

function readJsonFile<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch (err) {
    console.warn(`[export-static] Failed to read ${filePath}:`, err);
    return null;
  }
}

/**
 * 从上次缓存的静态 JSON 快照恢复历史新闻译文与 GitHub AI 导读，
 * 实现 GitHub Actions 跨次增量复用，避免重复消耗翻译与免费 AI 额度。
 */
function hydrateFromPreviousSnapshot() {
  const prevSources = readJsonFile<{ items?: PublicSource[] }>(
    path.join(PREV_DATA_DIR, 'sources.json'),
  );
  const allSources = db.select().from(sources).all();
  const sourceIdByName = new Map<string, number>();
  for (const s of allSources) {
    sourceIdByName.set(s.name, s.id);
  }
  const prevSourceNameById = new Map<number, string>();
  for (const ps of prevSources?.items ?? []) {
    prevSourceNameById.set(ps.id, ps.name);
  }

  const prevNews = readJsonFile<{ items?: NewsItem[] }>(
    path.join(PREV_DATA_DIR, 'news.json'),
  );
  let restoredNews = 0;
  for (const item of prevNews?.items ?? []) {
    const targetSourceId =
      (item.sourceName ? sourceIdByName.get(item.sourceName) : undefined) ??
      (prevSourceNameById.has(item.sourceId)
        ? sourceIdByName.get(prevSourceNameById.get(item.sourceId)!)
        : undefined) ??
      allSources.find((s) => s.region === item.region)?.id ??
      allSources[0]?.id;
    if (!targetSourceId) continue;

    const info = db
      .insert(newsItems)
      .values({
        sourceId: targetSourceId,
        region: item.region,
        batchDate: item.batchDate,
        originalUrl: item.originalUrl,
        urlHash: item.urlHash,
        title: item.title,
        summary: item.summary,
        extraUrl: item.extraUrl,
        score: item.score,
        publishedAt: item.publishedAt,
        createdAt: item.createdAt,
        titleZh: item.titleZh,
        summaryZh: item.summaryZh,
        titleEn: item.titleEn,
        summaryEn: item.summaryEn,
        aiStatus: item.aiStatus ?? 'pending',
        aiAnalyzedAt: item.aiAnalyzedAt ?? null,
      })
      .onConflictDoNothing({ target: newsItems.urlHash })
      .run();
    if (info.changes > 0) restoredNews++;
  }

  const prevGithub = readJsonFile<{ items?: GithubTrend[] }>(
    path.join(PREV_DATA_DIR, 'github.json'),
  );
  let restoredGithub = 0;
  for (const repo of prevGithub?.items ?? []) {
    const info = db
      .insert(githubTrends)
      .values({
        category: repo.category ?? 'new',
        batchDate: repo.batchDate,
        rank: repo.rank,
        repoFullName: repo.repoFullName,
        repoUrl: repo.repoUrl,
        defaultBranch: repo.defaultBranch ?? null,
        description: repo.description,
        language: repo.language,
        stars: repo.stars,
        starsDelta: repo.starsDelta ?? null,
        forks: repo.forks,
        license: repo.license,
        topicsJson: JSON.stringify(repo.topics ?? []),
        pushedAt: repo.pushedAt,
        createdAt: repo.createdAt,
        summaryZh: repo.summaryZh,
        worthReason: repo.worthReason,
        analysisJson: repo.analysis ? JSON.stringify(repo.analysis) : null,
        aiStatus: repo.aiStatus ?? 'pending',
        aiAnalyzedAt: repo.aiAnalyzedAt ?? null,
      })
      .onConflictDoNothing({
        target: [
          githubTrends.category,
          githubTrends.repoFullName,
          githubTrends.batchDate,
        ],
      })
      .run();
    if (info.changes > 0) restoredGithub++;
  }

  if (restoredNews > 0 || restoredGithub > 0) {
    console.log(
      `[export-static] Hydrated previous snapshot (news=${restoredNews}, github=${restoredGithub})`,
    );
  }
}

/**
 * 若存在 config/projects.json，将其作为静态站项目展示源同步进数据库。
 */
function syncProjectsFromConfig() {
  interface ProjectConfigEntry {
    slug: string;
    title: string;
    tagline: string;
    description: string;
    techStack?: string[];
    repoUrl?: string | null;
    demoUrl?: string | null;
    sortOrder?: number;
    isVisible?: boolean;
  }

  const entries = readJsonFile<ProjectConfigEntry[]>(PROJECTS_CONFIG_PATH);
  if (!Array.isArray(entries)) return;

  const configuredSlugs: string[] = [];
  for (const entry of entries) {
    if (!entry?.slug || !entry?.title) continue;
    configuredSlugs.push(entry.slug);
    db.insert(projects)
      .values({
        slug: entry.slug,
        title: entry.title,
        tagline: entry.tagline,
        description: entry.description,
        techStackJson: JSON.stringify(entry.techStack ?? []),
        repoUrl: entry.repoUrl ?? null,
        demoUrl: entry.demoUrl ?? null,
        sortOrder: entry.sortOrder ?? 0,
        isVisible: entry.isVisible ?? true,
      })
      .onConflictDoUpdate({
        target: projects.slug,
        set: {
          title: entry.title,
          tagline: entry.tagline,
          description: entry.description,
          techStackJson: JSON.stringify(entry.techStack ?? []),
          repoUrl: entry.repoUrl ?? null,
          demoUrl: entry.demoUrl ?? null,
          sortOrder: entry.sortOrder ?? 0,
          isVisible: entry.isVisible ?? true,
        },
      })
      .run();
  }

  if (configuredSlugs.length > 0) {
    db.delete(projects).where(notInArray(projects.slug, configuredSlugs)).run();
  } else {
    db.delete(projects).run();
  }
}

function writeJson(filename: string, data: unknown) {
  fs.writeFileSync(path.join(OUTPUT_DIR, filename), JSON.stringify(data), 'utf8');
}

function exportSnapshotFiles() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // 1. Public sources
  const publicSources: PublicSource[] = db
    .select({
      id: sources.id,
      name: sources.name,
      region: sources.region,
    })
    .from(sources)
    .where(eq(sources.isEnabled, true))
    .orderBy(asc(sources.id))
    .all();

  // 2. Recent news items
  const newsDates = db
    .selectDistinct({ date: newsItems.batchDate })
    .from(newsItems)
    .orderBy(desc(newsItems.batchDate))
    .limit(KEEP_DAYS)
    .all()
    .map((r) => r.date);

  const newsRows =
    newsDates.length > 0
      ? db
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
          .where(inArray(newsItems.batchDate, newsDates))
          .orderBy(desc(newsItems.publishedAt), desc(newsItems.id))
          .limit(MAX_NEWS_EXPORT)
          .all()
      : [];

  const exportedNews: NewsItem[] = newsRows.map((row) => ({
    ...row,
    sourceName: row.sourceName ?? undefined,
    aiStatus: (row.aiStatus ?? 'pending') as NewsItem['aiStatus'],
    aiAnalyzedAt: row.aiAnalyzedAt ?? null,
  }));

  // 3. Recent GitHub trends
  const ghDates = db
    .selectDistinct({ date: githubTrends.batchDate })
    .from(githubTrends)
    .orderBy(desc(githubTrends.batchDate))
    .limit(KEEP_DAYS)
    .all()
    .map((r) => r.date);

  const ghRows =
    ghDates.length > 0
      ? db
          .select()
          .from(githubTrends)
          .where(inArray(githubTrends.batchDate, ghDates))
          .orderBy(desc(githubTrends.batchDate), asc(githubTrends.rank), asc(githubTrends.id))
          .all()
      : [];

  const exportedGithub: GithubTrend[] = ghRows.map((row) => ({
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
    aiStatus: row.aiStatus,
    aiAnalyzedAt: row.aiAnalyzedAt ?? null,
  }));

  // 4. Visible projects
  const exportedProjects: Project[] = db
    .select()
    .from(projects)
    .where(eq(projects.isVisible, true))
    .orderBy(asc(projects.sortOrder), asc(projects.id))
    .all()
    .map((row) => ({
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
    }));

  // 5. Meta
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

  const enabledSourcesMeta = db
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

  const meta: MetaResponse = {
    lastNewsSyncAt: latestNews?.finishedAt ?? (exportedNews[0]?.createdAt ?? null),
    lastGithubSyncAt:
      latestGithub?.finishedAt ?? (exportedGithub[0]?.createdAt ?? null),
    sources: enabledSourcesMeta,
  };

  writeJson('sources.json', { items: publicSources });
  writeJson('news.json', { items: exportedNews });
  writeJson('github.json', { items: exportedGithub });
  writeJson('projects.json', { items: exportedProjects });
  writeJson('meta.json', meta);

  console.log(
    `[export-static] Exported to ${OUTPUT_DIR} (news=${exportedNews.length}, github=${exportedGithub.length}, projects=${exportedProjects.length}, sources=${publicSources.length})`,
  );
}

try {
  runMigrations();
  runSeed();
  if (shouldSync) {
    hydrateFromPreviousSnapshot();
    const newsRun = await syncNews();
    console.log('[export-static] sync:news =>', JSON.stringify(newsRun));
    const githubRun = await syncGithubTrends();
    console.log('[export-static] sync:github =>', JSON.stringify(githubRun));
    const aiRun = await runAiEnrich();
    console.log('[export-static] sync:ai =>', JSON.stringify(aiRun));
  }
  syncProjectsFromConfig();
  exportSnapshotFiles();
} finally {
  closeDatabase();
}
