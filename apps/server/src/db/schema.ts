import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// 1. 可配置新闻源
export const sources = sqliteTable('sources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  region: text('region', { enum: ['domestic', 'international'] }).notNull(),
  adapterType: text('adapter_type', {
    enum: ['rss', 'hn_algolia', 'tianapi'],
  }).notNull(),
  url: text('url').notNull().unique(),
  isEnabled: integer('is_enabled', { mode: 'boolean' }).notNull().default(true),
  fetchLimit: integer('fetch_limit').notNull().default(20),
  lastFetchedAt: integer('last_fetched_at'),
  lastError: text('last_error'),
});

// 2. 新闻条目（绝不存全文 HTML）
export const newsItems = sqliteTable(
  'news_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    region: text('region', { enum: ['domestic', 'international'] }).notNull(),
    batchDate: text('batch_date').notNull(),
    originalUrl: text('original_url').notNull(),
    urlHash: text('url_hash').notNull().unique(),
    title: text('title').notNull(),
    summary: text('summary'),
    extraUrl: text('extra_url'),
    score: integer('score'),
    publishedAt: integer('published_at').notNull(),
    createdAt: integer('created_at').notNull(),
    // AI 双语翻译字段（兼容旧行 ai_status 为 NULL）
    titleZh: text('title_zh'),
    summaryZh: text('summary_zh'),
    titleEn: text('title_en'),
    summaryEn: text('summary_en'),
    aiStatus: text('ai_status', {
      enum: ['pending', 'processing', 'done', 'failed', 'skipped'],
    }).default('pending'),
    aiAttempts: integer('ai_attempts').notNull().default(0),
    aiError: text('ai_error'),
    aiAnalyzedAt: integer('ai_analyzed_at'),
  },
  (table) => [
    index('idx_news_items_batch_region_published').on(
      table.batchDate,
      table.region,
      table.publishedAt,
    ),
    index('idx_news_items_source_batch_published').on(
      table.sourceId,
      table.batchDate,
      table.publishedAt,
    ),
    index('idx_news_items_ai_status_batch_published').on(
      table.aiStatus,
      table.batchDate,
      table.publishedAt,
    ),
  ],
);

// 3. GitHub 每日热点快照（new: 本周新项目 / rising: 近期爆火）
export const githubTrends = sqliteTable(
  'github_trends',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    category: text('category', { enum: ['new', 'rising'] })
      .notNull()
      .default('new'),
    batchDate: text('batch_date').notNull(),
    rank: integer('rank').notNull(),
    repoFullName: text('repo_full_name').notNull(),
    repoUrl: text('repo_url').notNull(),
    defaultBranch: text('default_branch'),
    description: text('description'),
    language: text('language'),
    stars: integer('stars').notNull().default(0),
    starsDelta: integer('stars_delta'),
    forks: integer('forks').notNull().default(0),
    license: text('license'),
    topicsJson: text('topics_json').notNull().default('[]'),
    pushedAt: integer('pushed_at'),
    createdAt: integer('created_at').notNull(),
    // AI 预解析字段
    summaryZh: text('summary_zh'),
    worthReason: text('worth_reason'),
    analysisJson: text('analysis_json'),
    aiStatus: text('ai_status', {
      enum: ['pending', 'processing', 'done', 'failed', 'skipped'],
    })
      .notNull()
      .default('pending'),
    aiAttempts: integer('ai_attempts').notNull().default(0),
    aiError: text('ai_error'),
    aiAnalyzedAt: integer('ai_analyzed_at'),
  },
  (table) => [
    uniqueIndex('uq_github_trends_cat_repo_batch').on(
      table.category,
      table.repoFullName,
      table.batchDate,
    ),
    index('idx_github_trends_batch_rank').on(table.batchDate, table.rank),
    index('idx_github_trends_cat_batch_rank').on(
      table.category,
      table.batchDate,
      table.rank,
    ),
    index('idx_github_trends_repo_full_name').on(table.repoFullName),
    index('idx_github_trends_ai_status_batch_rank').on(
      table.aiStatus,
      table.batchDate,
      table.rank,
    ),
  ],
);

// 4. 个人项目展示
export const projects = sqliteTable('projects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  tagline: text('tagline').notNull(),
  description: text('description').notNull(),
  techStackJson: text('tech_stack_json').notNull().default('[]'),
  repoUrl: text('repo_url'),
  demoUrl: text('demo_url'),
  sortOrder: integer('sort_order').notNull().default(0),
  isVisible: integer('is_visible', { mode: 'boolean' }).notNull().default(true),
});

// 5. 抓取运行记录
export const syncRuns = sqliteTable(
  'sync_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    jobName: text('job_name', { enum: ['news', 'github', 'ai'] }).notNull(),
    status: text('status', {
      enum: ['running', 'success', 'partial', 'failed'],
    }).notNull(),
    fetchedCount: integer('fetched_count').notNull().default(0),
    savedCount: integer('saved_count').notNull().default(0),
    durationMs: integer('duration_ms'),
    errorMsg: text('error_msg'),
    metaJson: text('meta_json'),
    startedAt: integer('started_at').notNull(),
    finishedAt: integer('finished_at'),
  },
  (table) => [
    index('idx_sync_runs_job_started').on(table.jobName, table.startedAt),
  ],
);

export type SourceRow = typeof sources.$inferSelect;
export type NewSourceRow = typeof sources.$inferInsert;
export type NewsItemRow = typeof newsItems.$inferSelect;
export type NewNewsItemRow = typeof newsItems.$inferInsert;
export type GithubTrendRow = typeof githubTrends.$inferSelect;
export type NewGithubTrendRow = typeof githubTrends.$inferInsert;
export type ProjectRow = typeof projects.$inferSelect;
export type NewProjectRow = typeof projects.$inferInsert;
export type SyncRunRow = typeof syncRuns.$inferSelect;
export type NewSyncRunRow = typeof syncRuns.$inferInsert;
