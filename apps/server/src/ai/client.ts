import { z } from 'zod';
import { getAiConfig, type AiConfig } from '../config.ts';
import { formatErrorMessage } from '../sync/utils.ts';

const DEFAULT_TIMEOUT_MS = 35_000;
const PRIMARY_WITH_FALLBACK_TIMEOUT_MS = 20_000;
const DEFAULT_RETRY_DELAY_MS = 1000;

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiJsonRequestOptions<T> {
  messages: AiChatMessage[];
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
  configOverride?: AiConfig;
  fetchImpl?: typeof fetch;
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
    };
  }>;
  error?: {
    message?: string;
    code?: string | number;
  };
}

export interface ProviderTarget {
  baseUrl: string;
  apiKey: string;
  model: string;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scrubSecrets(message: string, secrets: string[]): string {
  let out = message;
  for (const secret of secrets) {
    if (secret) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

/**
 * 剥离模型可能包裹的 ```json / ``` 代码围栏，并尽量提取最外层 JSON 对象。
 */
export function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('模型返回内容为空');
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = (fenceMatch?.[1] ?? trimmed).trim();

  if (candidate.startsWith('{') || candidate.startsWith('[')) {
    return candidate;
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }

  return candidate;
}

/**
 * 兼容模型偶尔在 JSON 字符串内输出未转义控制字符的情况。
 */
function parseJsonLenient(jsonText: string): unknown {
  try {
    return JSON.parse(jsonText);
  } catch {
    const cleaned = jsonText
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/\r\n/g, '\\n')
      .replace(/\r/g, '\\n');
    return JSON.parse(cleaned);
  }
}

function looksLikeUnsupportedResponseFormat(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 422) return false;
  return /response_format|json_object/i.test(bodyText);
}

function looksLikeUnsupportedThinking(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 422) return false;
  return /thinking/i.test(bodyText);
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

/**
 * 解析可选兜底目标：
 * - 若配置了 AI_FALLBACK_API_KEY + AI_FALLBACK_MODEL，则使用独立兜底服务商（如 DeepSeek）；
 * - 若未配 AI_FALLBACK_API_KEY 且未配独立 AI_FALLBACK_BASE_URL，但配置了不同的 AI_FALLBACK_MODEL，
 *   则兼容同服务商模型回退（前提是主 Key 存在）；
 * - 若未配 AI_FALLBACK_API_KEY 且 AI_FALLBACK_BASE_URL 指向外部服务商（如 DeepSeek），视为未启用兜底。
 */
export function resolveFallbackTarget(aiConfig: AiConfig): ProviderTarget | null {
  const fallbackModel = (aiConfig.fallbackModel ?? '').trim();
  if (!fallbackModel) return null;

  const fallbackApiKey = (aiConfig.fallbackApiKey ?? '').trim();
  const fallbackBaseUrl = (aiConfig.fallbackBaseUrl ?? '').trim().replace(/\/+$/, '');

  if (fallbackApiKey) {
    const baseUrl = fallbackBaseUrl || aiConfig.baseUrl;
    if (
      baseUrl === aiConfig.baseUrl &&
      fallbackApiKey === aiConfig.apiKey &&
      fallbackModel === aiConfig.model
    ) {
      return null;
    }
    return { baseUrl, apiKey: fallbackApiKey, model: fallbackModel };
  }

  // 未填兜底 Key：仅当没有指向不同服务商且指定了不同模型时，才允许同服务商回退
  if (
    aiConfig.apiKey &&
    (!fallbackBaseUrl || fallbackBaseUrl === aiConfig.baseUrl) &&
    fallbackModel !== aiConfig.model
  ) {
    return {
      baseUrl: aiConfig.baseUrl,
      apiKey: aiConfig.apiKey,
      model: fallbackModel,
    };
  }

  return null;
}

async function postChatCompletion(
  target: ProviderTarget,
  payload: Record<string, unknown>,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<{ status: number; ok: boolean; bodyText: string }> {
  const endpoint = `${target.baseUrl}/chat/completions`;
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${target.apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const bodyText = await response.text();
  return { status: response.status, ok: response.ok, bodyText };
}

type ProviderAttemptOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; error: Error };

async function runWithTarget<T>(
  target: ProviderTarget,
  maxAttempts: number,
  secrets: string[],
  options: AiJsonRequestOptions<T>,
  timeoutMs: number,
  retryDelayMs: number,
  fetchImpl: typeof fetch,
): Promise<ProviderAttemptOutcome<T>> {
  const basePayload: Record<string, unknown> = {
    model: target.model,
    messages: options.messages,
    temperature: options.temperature ?? 0.2,
  };
  if (options.maxTokens !== undefined) {
    basePayload.max_tokens = options.maxTokens;
  }

  // 主模型与兜底模型均默认关闭思考模式，避免浪费推理 token 与超时；不支持时自动剥离降级
  let useResponseFormat = true;
  let useThinkingDisabled = true;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const buildPayload = () => {
      const p: Record<string, unknown> = { ...basePayload };
      if (useResponseFormat) {
        p.response_format = { type: 'json_object' };
      }
      if (useThinkingDisabled) {
        p.thinking = { type: 'disabled' };
      }
      return p;
    };

    try {
      let res = await postChatCompletion(target, buildPayload(), timeoutMs, fetchImpl);

      for (let downgrade = 0; downgrade < 2 && !res.ok; downgrade++) {
        if (
          useThinkingDisabled &&
          looksLikeUnsupportedThinking(res.status, res.bodyText)
        ) {
          useThinkingDisabled = false;
          res = await postChatCompletion(target, buildPayload(), timeoutMs, fetchImpl);
          continue;
        }
        if (
          useResponseFormat &&
          looksLikeUnsupportedResponseFormat(res.status, res.bodyText)
        ) {
          useResponseFormat = false;
          res = await postChatCompletion(target, buildPayload(), timeoutMs, fetchImpl);
          continue;
        }
        break;
      }

      if (!res.ok) {
        let detail = '';
        try {
          const parsedErr = JSON.parse(res.bodyText) as ChatCompletionResponse;
          detail = parsedErr.error?.message ? `: ${parsedErr.error.message}` : '';
        } catch {
          detail = res.bodyText ? `: ${res.bodyText.slice(0, 180)}` : '';
        }
        const err = new Error(
          scrubSecrets(`AI HTTP ${res.status}${detail}`, secrets),
        );
        if (attempt < maxAttempts && isRetryableStatus(res.status)) {
          lastError = err;
          await sleep(retryDelayMs);
          continue;
        }
        return { ok: false, error: err };
      }

      let parsedBody: ChatCompletionResponse;
      try {
        parsedBody = JSON.parse(res.bodyText) as ChatCompletionResponse;
      } catch {
        return { ok: false, error: new Error('AI 响应不是合法 JSON') };
      }

      const rawContent = parsedBody.choices?.[0]?.message?.content;
      if (typeof rawContent !== 'string' || !rawContent.trim()) {
        return { ok: false, error: new Error('AI 返回 content 为空') };
      }

      const jsonText = extractJsonText(rawContent);
      let jsonValue: unknown;
      try {
        jsonValue = parseJsonLenient(jsonText);
      } catch (parseErr) {
        return {
          ok: false,
          error: new Error(
            scrubSecrets(
              `AI 输出 JSON 解析失败: ${formatErrorMessage(parseErr, 180)}`,
              secrets,
            ),
          ),
        };
      }

      const validated = options.schema.safeParse(jsonValue);
      if (!validated.success) {
        const issueMsg = validated.error.issues
          .slice(0, 2)
          .map((i) => `${i.path.join('.') || 'root'}:${i.message}`)
          .join('; ');
        return {
          ok: false,
          error: new Error(
            scrubSecrets(`AI 输出结构校验失败: ${issueMsg}`, secrets),
          ),
        };
      }

      return { ok: true, data: validated.data };
    } catch (err) {
      const safeErr = new Error(
        scrubSecrets(formatErrorMessage(err, 320), secrets),
      );
      lastError = safeErr;
      const isHttpNonRetryable =
        /^AI HTTP (4\d\d|3\d\d)/.test(safeErr.message) &&
        !/^AI HTTP 429/.test(safeErr.message);
      const isSchemaOrParseErr =
        safeErr.message.startsWith('AI 输出') ||
        safeErr.message.startsWith('AI 响应不是合法 JSON') ||
        safeErr.message.startsWith('AI 返回 content 为空');
      if (attempt < maxAttempts && !isHttpNonRetryable && !isSchemaOrParseErr) {
        await sleep(retryDelayMs);
        continue;
      }
      return { ok: false, error: safeErr };
    }
  }

  return { ok: false, error: lastError ?? new Error('AI 调用失败') };
}

export async function callAiJson<T>(options: AiJsonRequestOptions<T>): Promise<T> {
  const aiConfig = options.configOverride ?? getAiConfig();
  const fallbackTarget = resolveFallbackTarget(aiConfig);

  if (!aiConfig.apiKey && !fallbackTarget) {
    throw new Error('AI_API_KEY 未配置');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const secrets = [aiConfig.apiKey, aiConfig.fallbackApiKey ?? ''].filter(Boolean);

  // 若配置了主模型 Key：先走主模型（有兜底时主模型失败快速切换，不额外浪费退避等待；无兜底时重试 1 次）
  if (aiConfig.apiKey) {
    const primaryTarget: ProviderTarget = {
      baseUrl: aiConfig.baseUrl,
      apiKey: aiConfig.apiKey,
      model: aiConfig.model,
    };
    const primaryAttempts = fallbackTarget ? 1 : 2;
    const primaryTimeoutMs =
      options.timeoutMs ??
      (fallbackTarget ? PRIMARY_WITH_FALLBACK_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
    const primary = await runWithTarget(
      primaryTarget,
      primaryAttempts,
      secrets,
      options,
      primaryTimeoutMs,
      retryDelayMs,
      fetchImpl,
    );
    if (primary.ok) {
      return primary.data;
    }

    if (!fallbackTarget) {
      throw primary.error;
    }

    console.warn(
      `[ai] Primary (${primaryTarget.model}) failed (${primary.error.message}), switching to fallback (${fallbackTarget.model})`,
    );
    const fallback = await runWithTarget(
      fallbackTarget,
      2,
      secrets,
      options,
      timeoutMs,
      retryDelayMs,
      fetchImpl,
    );
    if (fallback.ok) {
      return fallback.data;
    }
    throw fallback.error;
  }

  // 主 Key 未填但配置了兜底 Key 时，直接使用兜底服务商
  const fallbackOnly = await runWithTarget(
    fallbackTarget!,
    2,
    secrets,
    options,
    timeoutMs,
    retryDelayMs,
    fetchImpl,
  );
  if (fallbackOnly.ok) {
    return fallbackOnly.data;
  }
  throw fallbackOnly.error;
}
