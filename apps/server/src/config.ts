import path from 'node:path';
import dotenv from 'dotenv';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

dotenv.config({ path: path.resolve(REPO_ROOT, '.env') });

export function resolveDatabasePath(rawUrl?: string): string {
  const raw = (rawUrl ?? process.env.DATABASE_URL ?? './data/app.db').trim();
  if (raw === ':memory:') {
    return ':memory:';
  }
  return path.isAbsolute(raw) ? raw : path.resolve(REPO_ROOT, raw);
}

export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../drizzle');
export const WEB_DIST_DIR = path.resolve(REPO_ROOT, 'apps/web/dist');

const parsedPort = Number(process.env.PORT || 3000);

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isFinite(num) && Number.isInteger(num) && num > 0 ? num : fallback;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isFinite(num) && Number.isInteger(num) && num >= 0 ? num : fallback;
}

function stripTrailingSlashes(raw: string): string {
  return raw.replace(/\/+$/, '');
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  fallbackBaseUrl?: string;
  fallbackApiKey?: string;
  fallbackModel?: string;
  concurrency: number;
  requestIntervalMs: number;
  batchLimit: number;
}

export interface TranslateConfig {
  baiduAppId: string;
  baiduKey: string;
  baiduMode: 'ai' | 'vip';
}

/**
 * 动态读取当前环境变量中的 AI 配置，便于单元测试切换 Key 与限速参数。
 * 默认仅使用智谱免费 GLM（主 glm-4.7-flash，限流/报错自动回退同服务商免费 glm-4-flash-250414）。
 */
export function getAiConfig(): AiConfig {
  const rawBaseUrl =
    (process.env.AI_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4').trim() ||
    'https://open.bigmodel.cn/api/paas/v4';
  const rawFallbackBaseUrl = (process.env.AI_FALLBACK_BASE_URL || '').trim();
  const rawFallbackApiKey = (process.env.AI_FALLBACK_API_KEY || '').trim();
  const rawFallbackModel =
    process.env.AI_FALLBACK_MODEL !== undefined
      ? process.env.AI_FALLBACK_MODEL.trim()
      : 'glm-4-flash-250414';
  return {
    baseUrl: stripTrailingSlashes(rawBaseUrl),
    apiKey: (process.env.AI_API_KEY || '').trim(),
    model:
      (process.env.AI_MODEL || 'glm-4.7-flash').trim() || 'glm-4.7-flash',
    fallbackBaseUrl: rawFallbackBaseUrl
      ? stripTrailingSlashes(rawFallbackBaseUrl)
      : undefined,
    fallbackApiKey: rawFallbackApiKey,
    fallbackModel: rawFallbackModel,
    concurrency: parsePositiveInt(process.env.AI_CONCURRENCY, 2),
    requestIntervalMs: parseNonNegativeInt(process.env.AI_REQUEST_INTERVAL_MS, 400),
    batchLimit: parsePositiveInt(process.env.AI_BATCH_LIMIT, 12),
  };
}

/**
 * 动态读取当前环境变量中的新闻翻译配置（百度翻译开放平台）。
 */
export function getTranslateConfig(): TranslateConfig {
  const rawMode = (process.env.BAIDU_TRANSLATE_MODE || 'ai').trim().toLowerCase();
  return {
    baiduAppId: (process.env.BAIDU_TRANSLATE_APPID || '').trim(),
    baiduKey: (process.env.BAIDU_TRANSLATE_KEY || '').trim(),
    baiduMode: rawMode === 'vip' ? 'vip' : 'ai',
  };
}

export const config = {
  port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000,
  enableCron: process.env.ENABLE_CRON === 'true',
  syncTz: (process.env.SYNC_TZ || 'Asia/Shanghai').trim() || 'Asia/Shanghai',
  adminToken: (process.env.ADMIN_TOKEN || '').trim(),
  githubToken: (process.env.GITHUB_TOKEN || '').trim(),
  tianapiKey: (process.env.TIANAPI_KEY || '').trim(),
  fetchProxyUrl: (process.env.FETCH_PROXY_URL || '').trim(),
};
