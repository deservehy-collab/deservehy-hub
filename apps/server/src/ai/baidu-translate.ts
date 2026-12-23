import { createHash } from 'node:crypto';
import { getTranslateConfig, type TranslateConfig } from '../config.ts';
import { formatErrorMessage } from '../sync/utils.ts';

const BAIDU_AI_ENDPOINT = 'https://fanyi-api.baidu.com/ait/api/aiTextTranslate';
const BAIDU_VIP_ENDPOINT = 'https://fanyi-api.baidu.com/api/trans/vip/translate';
const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_RETRY_DELAY_MS = 800;

interface BaiduTranslateResponse {
  from?: string;
  to?: string;
  trans_result?: Array<{
    src?: string;
    dst?: string;
  }>;
  error_code?: string | number;
  error_msg?: string;
}

export interface BaiduNewsTranslateOptions {
  title: string;
  summary: string | null | undefined;
  from: 'en' | 'zh';
  to: 'zh' | 'en';
  configOverride?: TranslateConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryDelayMs?: number;
}

export interface BaiduNewsTranslateResult {
  title: string;
  summary: string | null;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scrubSecret(message: string, secret: string): string {
  if (!secret) return message;
  return message.split(secret).join('[REDACTED]');
}

function foldSingleLine(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function isRetryableHttp(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

export function isBaiduTranslateConfigured(
  cfg: TranslateConfig = getTranslateConfig(),
): boolean {
  return Boolean(cfg.baiduAppId && cfg.baiduKey);
}

export async function translateNewsWithBaidu(
  options: BaiduNewsTranslateOptions,
): Promise<BaiduNewsTranslateResult> {
  const cfg = options.configOverride ?? getTranslateConfig();
  if (!cfg.baiduAppId || !cfg.baiduKey) {
    throw new Error('百度翻译未配置 BAIDU_TRANSLATE_APPID 或 BAIDU_TRANSLATE_KEY');
  }

  const cleanTitle = foldSingleLine(options.title);
  if (!cleanTitle) {
    throw new Error('待翻译标题为空');
  }
  const cleanSummary = options.summary ? foldSingleLine(options.summary) : '';
  const hasSummary = Boolean(cleanSummary);
  const q = hasSummary ? `${cleanTitle}\n${cleanSummary}` : cleanTitle;

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      let response: Response;
      if (cfg.baiduMode === 'vip') {
        const salt = String(Date.now());
        const sign = createHash('md5')
          .update(`${cfg.baiduAppId}${q}${salt}${cfg.baiduKey}`)
          .digest('hex');
        const params = new URLSearchParams({
          q,
          from: options.from,
          to: options.to,
          appid: cfg.baiduAppId,
          salt,
          sign,
        });
        response = await fetchImpl(BAIDU_VIP_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params.toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } else {
        response = await fetchImpl(BAIDU_AI_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.baiduKey}`,
          },
          body: JSON.stringify({
            appid: cfg.baiduAppId,
            from: options.from,
            to: options.to,
            q,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      }

      const bodyText = await response.text();
      if (!response.ok) {
        const err = new Error(
          scrubSecret(
            `百度翻译 HTTP ${response.status}: ${bodyText.slice(0, 160)}`,
            cfg.baiduKey,
          ),
        );
        if (attempt < 2 && isRetryableHttp(response.status)) {
          lastError = err;
          await sleep(retryDelayMs);
          continue;
        }
        throw err;
      }

      let parsed: BaiduTranslateResponse;
      try {
        parsed = JSON.parse(bodyText) as BaiduTranslateResponse;
      } catch {
        throw new Error('百度翻译响应不是合法 JSON');
      }

      if (parsed.error_code !== undefined) {
        const code = String(parsed.error_code);
        const msg = parsed.error_msg ?? '未知错误';
        const err = new Error(
          scrubSecret(`百度翻译错误 (${code}): ${msg}`, cfg.baiduKey),
        );
        // 54003 = 访问频率受限（QPS 超限），做 1 次短退避重试
        if (attempt < 2 && code === '54003') {
          lastError = err;
          await sleep(Math.max(retryDelayMs, 1000));
          continue;
        }
        throw err;
      }

      const lines = (parsed.trans_result ?? [])
        .map((item) => (typeof item.dst === 'string' ? item.dst.trim() : ''))
        .filter(Boolean);

      if (lines.length === 0) {
        throw new Error('百度翻译返回结果为空');
      }

      const translatedTitle = lines[0]!;
      const translatedSummary = hasSummary
        ? lines.slice(1).join(' ').trim() || null
        : null;

      return {
        title: translatedTitle,
        summary: translatedSummary,
      };
    } catch (err) {
      const safeErr = new Error(
        scrubSecret(formatErrorMessage(err, 280), cfg.baiduKey),
      );
      lastError = safeErr;
      const isNonRetryableBaiduErr =
        /^百度翻译错误 \((?!54003\))/.test(safeErr.message) ||
        (/^百度翻译 HTTP (4\d\d|3\d\d)/.test(safeErr.message) &&
          !/^百度翻译 HTTP 429/.test(safeErr.message)) ||
        safeErr.message.startsWith('百度翻译响应不是合法 JSON') ||
        safeErr.message.startsWith('百度翻译返回结果为空');

      if (attempt < 2 && !isNonRetryableBaiduErr) {
        await sleep(retryDelayMs);
        continue;
      }
      throw safeErr;
    }
  }

  throw lastError ?? new Error('百度翻译调用失败');
}
