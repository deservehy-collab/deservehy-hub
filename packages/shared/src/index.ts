import { z } from 'zod';

// Enums & primitives
export const newsRegionSchema = z.enum(['domestic', 'international']);
export type NewsRegion = z.infer<typeof newsRegionSchema>;

export const newsRegionFilterSchema = z.enum(['all', 'domestic', 'international']);
export type NewsRegionFilter = z.infer<typeof newsRegionFilterSchema>;

export const sourceAdapterTypeSchema = z.enum(['rss', 'hn_algolia', 'tianapi']);
export type SourceAdapterType = z.infer<typeof sourceAdapterTypeSchema>;

export const syncJobNameSchema = z.enum(['news', 'github', 'ai']);
export type SyncJobName = z.infer<typeof syncJobNameSchema>;

export const aiStatusSchema = z.enum([
  'pending',
  'processing',
  'done',
  'failed',
  'skipped',
]);
export type AiStatus = z.infer<typeof aiStatusSchema>;

export const githubStructureItemSchema = z.object({
  path: z.string().trim().min(1).max(200),
  desc: z.string().trim().min(1).max(200),
});
export type GithubStructureItem = z.infer<typeof githubStructureItemSchema>;

export const githubAnalysisSchema = z.object({
  highlights: z.array(z.string().trim().min(1).max(240)).max(8).default([]),
  tech_stack: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  structure_guide: z.array(githubStructureItemSchema).max(20).default([]),
  quick_start: z
    .union([
      z.string().trim().max(1200),
      z.array(z.string().trim().min(1).max(400)).max(10),
    ])
    .nullable()
    .optional(),
  limitations: z.string().trim().max(500).nullable().optional(),
});
export type GithubAnalysis = z.infer<typeof githubAnalysisSchema>;

export const syncRunStatusSchema = z.enum(['running', 'success', 'partial', 'failed']);
export type SyncRunStatus = z.infer<typeof syncRunStatusSchema>;

export const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
  error: '日期格式须为 YYYY-MM-DD',
});

export function isSafeHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const safeHttpUrlSchema = z.url().refine((u) => isSafeHttpUrl(u), {
  error: '仅允许 http 或 https 链接',
});

// Entity schemas
export const sourceSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  region: newsRegionSchema,
  adapterType: sourceAdapterTypeSchema,
  url: safeHttpUrlSchema,
  isEnabled: z.boolean(),
  fetchLimit: z.number().int().positive(),
  lastFetchedAt: z.number().int().nullable(),
  lastError: z.string().nullable(),
});
export type Source = z.infer<typeof sourceSchema>;

export const publicSourceSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  region: newsRegionSchema,
});
export type PublicSource = z.infer<typeof publicSourceSchema>;

export const publicSourcesResponseSchema = z.object({
  items: z.array(publicSourceSchema),
});
export type PublicSourcesResponse = z.infer<typeof publicSourcesResponseSchema>;

export const newsItemSchema = z.object({
  id: z.number().int().positive(),
  sourceId: z.number().int().positive(),
  sourceName: z.string().optional(),
  region: newsRegionSchema,
  batchDate: dateStringSchema,
  originalUrl: safeHttpUrlSchema,
  urlHash: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().max(300).nullable(),
  extraUrl: safeHttpUrlSchema.nullable(),
  score: z.number().int().nullable(),
  publishedAt: z.number().int(),
  createdAt: z.number().int(),
  titleZh: z.string().nullable(),
  summaryZh: z.string().nullable(),
  titleEn: z.string().nullable(),
  summaryEn: z.string().nullable(),
  aiStatus: aiStatusSchema.nullable(),
  aiAttempts: z.number().int().nonnegative().optional(),
  aiError: z.string().nullable().optional(),
  aiAnalyzedAt: z.number().int().nullable().optional(),
});
export type NewsItem = z.infer<typeof newsItemSchema>;

export const newsDetailResponseSchema = z.object({
  item: newsItemSchema,
});
export type NewsDetailResponse = z.infer<typeof newsDetailResponseSchema>;

export const newsTranslateBodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(10),
  lang: z.enum(['zh', 'en']),
});
export type NewsTranslateBody = z.infer<typeof newsTranslateBodySchema>;

export const newsTranslateResponseSchema = z.object({
  items: z.array(newsItemSchema),
  configured: z.boolean(),
});
export type NewsTranslateResponse = z.infer<typeof newsTranslateResponseSchema>;

export const githubTrendCategorySchema = z.enum(['new', 'rising']);
export type GithubTrendCategory = z.infer<typeof githubTrendCategorySchema>;

export const githubTrendSchema = z.object({
  id: z.number().int().positive(),
  category: githubTrendCategorySchema.default('new'),
  batchDate: dateStringSchema,
  rank: z.number().int().positive(),
  repoFullName: z.string().min(1),
  repoUrl: safeHttpUrlSchema,
  defaultBranch: z.string().nullable().optional(),
  description: z.string().max(300).nullable(),
  language: z.string().nullable(),
  stars: z.number().int().nonnegative(),
  starsDelta: z.number().int().nonnegative().nullable().optional(),
  forks: z.number().int().nonnegative(),
  license: z.string().nullable(),
  topics: z.array(z.string()),
  pushedAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  summaryZh: z.string().nullable(),
  worthReason: z.string().nullable(),
  analysis: githubAnalysisSchema.nullable().optional(),
  aiStatus: aiStatusSchema.optional(),
  aiAttempts: z.number().int().nonnegative().optional(),
  aiError: z.string().nullable().optional(),
  aiAnalyzedAt: z.number().int().nullable().optional(),
});
export type GithubTrend = z.infer<typeof githubTrendSchema>;

export const githubTrendDetailResponseSchema = z.object({
  item: githubTrendSchema,
});
export type GithubTrendDetailResponse = z.infer<
  typeof githubTrendDetailResponseSchema
>;

export const projectSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string().min(1),
  title: z.string().min(1),
  tagline: z.string().min(1),
  description: z.string().min(1),
  techStack: z.array(z.string()),
  repoUrl: safeHttpUrlSchema.nullable(),
  demoUrl: safeHttpUrlSchema.nullable(),
  sortOrder: z.number().int(),
  isVisible: z.boolean(),
});
export type Project = z.infer<typeof projectSchema>;

export const syncRunSchema = z.object({
  id: z.number().int().positive(),
  jobName: syncJobNameSchema,
  status: syncRunStatusSchema,
  fetchedCount: z.number().int().nonnegative(),
  savedCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().nullable(),
  errorMsg: z.string().max(1000).nullable(),
  metaJson: z.string().nullable().optional(),
  startedAt: z.number().int(),
  finishedAt: z.number().int().nullable(),
});
export type SyncRun = z.infer<typeof syncRunSchema>;

// API query & response schemas
export const newsQuerySchema = z.object({
  region: newsRegionFilterSchema.default('all'),
  sourceId: z.coerce.number().int().positive().optional(),
  date: dateStringSchema.optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type NewsQuery = z.infer<typeof newsQuerySchema>;

export const newsListResponseSchema = z.object({
  items: z.array(newsItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  date: dateStringSchema.nullable(),
});
export type NewsListResponse = z.infer<typeof newsListResponseSchema>;

export const newsDateSummarySchema = z.object({
  date: dateStringSchema,
  count: z.number().int().nonnegative(),
});
export type NewsDateSummary = z.infer<typeof newsDateSummarySchema>;

export const newsDatesResponseSchema = z.object({
  dates: z.array(newsDateSummarySchema),
});
export type NewsDatesResponse = z.infer<typeof newsDatesResponseSchema>;

export const githubTrendsQuerySchema = z.object({
  category: githubTrendCategorySchema.default('new'),
  date: dateStringSchema.optional(),
  language: z.string().trim().max(50).optional(),
  q: z.string().trim().max(100).optional(),
});
export type GithubTrendsQuery = z.infer<typeof githubTrendsQuerySchema>;

export const githubTrendsResponseSchema = z.object({
  items: z.array(githubTrendSchema),
  date: dateStringSchema.nullable(),
  availableDates: z.array(dateStringSchema),
  languages: z.array(z.string()),
});
export type GithubTrendsResponse = z.infer<typeof githubTrendsResponseSchema>;

export const projectsResponseSchema = z.object({
  items: z.array(projectSchema),
});
export type ProjectsResponse = z.infer<typeof projectsResponseSchema>;

export const sourceHealthSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  region: newsRegionSchema,
  adapterType: sourceAdapterTypeSchema,
  lastFetchedAt: z.number().int().nullable(),
  lastError: z.string().nullable(),
});
export type SourceHealth = z.infer<typeof sourceHealthSchema>;

export const metaResponseSchema = z.object({
  lastNewsSyncAt: z.number().int().nullable(),
  lastGithubSyncAt: z.number().int().nullable(),
  sources: z.array(sourceHealthSchema),
});
export type MetaResponse = z.infer<typeof metaResponseSchema>;

export const syncJobParamSchema = z.object({
  job: syncJobNameSchema,
});
export type SyncJobParam = z.infer<typeof syncJobParamSchema>;

export const syncTriggerResponseSchema = z.object({
  run: syncRunSchema,
});
export type SyncTriggerResponse = z.infer<typeof syncTriggerResponseSchema>;

export const adminLoginBodySchema = z.object({
  password: z
    .string()
    .min(1, { error: '请输入管理员密码' })
    .max(200),
});
export type AdminLoginBody = z.infer<typeof adminLoginBodySchema>;

export const adminSessionResponseSchema = z.object({
  authenticated: z.boolean(),
  configured: z.boolean(),
});
export type AdminSessionResponse = z.infer<typeof adminSessionResponseSchema>;

export const adminSyncRunsResponseSchema = z.object({
  runs: z.array(syncRunSchema),
});
export type AdminSyncRunsResponse = z.infer<typeof adminSyncRunsResponseSchema>;

// Admin source governance schemas
export const adminSourceUpdateSchema = z
  .object({
    isEnabled: z.boolean().optional(),
    fetchLimit: z.number().int().min(1).max(100).optional(),
    clearError: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.isEnabled !== undefined ||
      data.fetchLimit !== undefined ||
      data.clearError === true,
    { error: '请至少提供一项要更新的信源字段' },
  );
export type AdminSourceUpdate = z.infer<typeof adminSourceUpdateSchema>;

export const adminSourcesResponseSchema = z.object({
  items: z.array(sourceSchema),
});
export type AdminSourcesResponse = z.infer<typeof adminSourcesResponseSchema>;

export const adminSourceUpdateResponseSchema = z.object({
  item: sourceSchema,
});
export type AdminSourceUpdateResponse = z.infer<
  typeof adminSourceUpdateResponseSchema
>;

// Admin project CRUD schemas
export const projectSlugSchema = z
  .string()
  .trim()
  .min(1, { error: '请输入项目标识 slug' })
  .max(64, { error: 'slug 长度不能超过 64 个字符' })
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    error: 'slug 仅允许小写字母、数字和单个连字符',
  });

export const optionalSafeHttpUrlSchema = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return null;
  if (value === undefined) return null;
  return typeof value === 'string' ? value.trim() : value;
}, safeHttpUrlSchema.nullable());

export const adminProjectCreateSchema = z.object({
  slug: projectSlugSchema,
  title: z.string().trim().min(1, { error: '请输入项目标题' }).max(80),
  tagline: z.string().trim().min(1, { error: '请输入一句话简介' }).max(160),
  description: z.string().trim().min(1, { error: '请输入项目说明' }).max(1000),
  techStack: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  repoUrl: optionalSafeHttpUrlSchema.default(null),
  demoUrl: optionalSafeHttpUrlSchema.default(null),
  sortOrder: z.number().int().min(-999).max(9999).default(0),
  isVisible: z.boolean().default(true),
});
export type AdminProjectCreate = z.infer<typeof adminProjectCreateSchema>;

export const adminProjectUpdateSchema = z
  .object({
    slug: projectSlugSchema.optional(),
    title: z.string().trim().min(1, { error: '请输入项目标题' }).max(80).optional(),
    tagline: z
      .string()
      .trim()
      .min(1, { error: '请输入一句话简介' })
      .max(160)
      .optional(),
    description: z
      .string()
      .trim()
      .min(1, { error: '请输入项目说明' })
      .max(1000)
      .optional(),
    techStack: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    repoUrl: optionalSafeHttpUrlSchema.optional(),
    demoUrl: optionalSafeHttpUrlSchema.optional(),
    sortOrder: z.number().int().min(-999).max(9999).optional(),
    isVisible: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.slug !== undefined ||
      data.title !== undefined ||
      data.tagline !== undefined ||
      data.description !== undefined ||
      data.techStack !== undefined ||
      data.repoUrl !== undefined ||
      data.demoUrl !== undefined ||
      data.sortOrder !== undefined ||
      data.isVisible !== undefined,
    { error: '请至少提供一项要更新的项目字段' },
  );
export type AdminProjectUpdate = z.infer<typeof adminProjectUpdateSchema>;

export const adminProjectMutationResponseSchema = z.object({
  item: projectSchema,
});
export type AdminProjectMutationResponse = z.infer<
  typeof adminProjectMutationResponseSchema
>;

export const adminProjectDeleteResponseSchema = z.object({
  deletedId: z.number().int().positive(),
});
export type AdminProjectDeleteResponse = z.infer<
  typeof adminProjectDeleteResponseSchema
>;

// Admin AI status & control schemas
export const aiQueueCountsSchema = z.object({
  pending: z.number().int().nonnegative(),
  processing: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
});
export type AiQueueCounts = z.infer<typeof aiQueueCountsSchema>;

export const adminAiFailureItemSchema = z.object({
  type: z.enum(['news', 'github']),
  id: z.number().int().positive(),
  label: z.string(),
  aiAttempts: z.number().int().nonnegative(),
  aiError: z.string().nullable(),
});
export type AdminAiFailureItem = z.infer<typeof adminAiFailureItemSchema>;

export const translateProviderSchema = z.enum(['baidu', 'llm', 'none']);
export type TranslateProvider = z.infer<typeof translateProviderSchema>;

export const adminAiStatusResponseSchema = z.object({
  configured: z.boolean(),
  model: z.string(),
  fallbackConfigured: z.boolean().optional(),
  fallbackModel: z.string().nullable().optional(),
  translateProvider: translateProviderSchema.optional(),
  github: aiQueueCountsSchema,
  news: aiQueueCountsSchema,
  recentFailures: z.array(adminAiFailureItemSchema),
});
export type AdminAiStatusResponse = z.infer<typeof adminAiStatusResponseSchema>;

export const adminAiRetryBodySchema = z.object({
  target: z.enum(['all', 'news', 'github']).default('all'),
});
export type AdminAiRetryBody = z.infer<typeof adminAiRetryBodySchema>;

export const adminAiRetryResponseSchema = z.object({
  resetGithub: z.number().int().nonnegative(),
  resetNews: z.number().int().nonnegative(),
});
export type AdminAiRetryResponse = z.infer<typeof adminAiRetryResponseSchema>;

export const adminGithubReanalyzeResponseSchema = z.object({
  item: githubTrendSchema,
});
export type AdminGithubReanalyzeResponse = z.infer<
  typeof adminGithubReanalyzeResponseSchema
>;
