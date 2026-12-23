import { createHash } from 'node:crypto';
import { isSafeHttpUrl } from '@hub/shared';
import { config } from '../config.ts';

const STRIPPED_QUERY_KEYS = new Set(['ref', 'source', 'fbclid']);
const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

export function formatBatchDate(ms: number, timeZone = config.syncTz): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(ms));
}

export function normalizeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!isSafeHttpUrl(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  for (const key of [...parsed.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || STRIPPED_QUERY_KEYS.has(lower)) {
      parsed.searchParams.delete(key);
    }
  }

  parsed.hash = '';
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  }

  return parsed.toString();
}

export function hashUrl(normalizedUrl: string): string {
  return createHash('sha256').update(normalizedUrl).digest('hex');
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

export function truncateText(
  raw: string | null | undefined,
  maxLen = 300,
): string | null {
  if (!raw) return null;
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return null;
  if (normalized.length <= maxLen) return normalized;
  return normalized.slice(0, maxLen).trimEnd();
}

export function stripHtmlAndTruncate(
  raw: string | null | undefined,
  maxLen = 300,
): string | null {
  if (!raw) return null;
  const withoutBlocks = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const withoutTags = withoutBlocks.replace(/<[^>]+>/g, ' ');
  const decoded = decodeHtmlEntities(withoutTags);
  return truncateText(decoded, maxLen);
}

export function parseTimestampMs(
  raw: string | number | Date | null | undefined,
  fallbackMs: number,
): number {
  if (raw === null || raw === undefined) return fallbackMs;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : fallbackMs;
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return fallbackMs;
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw);
  }
  const trimmed = raw.trim();
  if (!trimmed) return fallbackMs;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : fallbackMs;
}

function detectCharset(contentType: string | null, bytes: Uint8Array): string {
  const headerMatch = contentType?.match(/charset\s*=\s*["']?([\w-]+)["']?/i);
  if (headerMatch?.[1]) {
    return headerMatch[1].toLowerCase();
  }

  const head = new TextDecoder('ascii', { fatal: false }).decode(
    bytes.subarray(0, 256),
  );
  const xmlMatch = head.match(/<\?xml[^>]*encoding=["']([\w-]+)["']/i);
  if (xmlMatch?.[1]) {
    return xmlMatch[1].toLowerCase();
  }

  return 'utf-8';
}

function decodeBytes(bytes: Uint8Array, contentType: string | null): string {
  const rawCharset = detectCharset(contentType, bytes);
  const charset =
    rawCharset === 'gb2312' || rawCharset === 'gbk' ? 'gb18030' : rawCharset;
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export interface FetchTextResult {
  text: string;
  headers: Headers;
  status: number;
}

export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, statusText: string, message?: string) {
    super(message ?? `HTTP ${status} ${statusText}`.trim());
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchTextWithLimit(
  url: string,
  options: RequestInit & {
    timeoutMs?: number;
    maxBytes?: number;
    retries?: number;
    retryDelayMs?: number;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<FetchTextResult> {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    retries = 1,
    retryDelayMs = 800,
    fetchImpl = fetch,
    signal: callerSignal,
    ...rest
  } = options;

  let lastError: unknown;
  const maxAttempts = Math.max(1, retries + 1);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal
      ? AbortSignal.any([callerSignal, timeoutSignal])
      : timeoutSignal;

    try {
      const response = await fetchImpl(url, {
        ...rest,
        signal,
      });

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        const err = new HttpStatusError(response.status, response.statusText);
        if (attempt < maxAttempts && isRetryableStatus(response.status)) {
          lastError = err;
          await sleep(retryDelayMs * attempt);
          continue;
        }
        throw err;
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const contentLength = Number(contentLengthHeader);
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
          await response.body?.cancel();
          throw new Error(`响应体超出限制 (${contentLength} > ${maxBytes} bytes)`);
        }
      }

      const body = response.body;
      let merged: Uint8Array;

      if (!body) {
        const buf = new Uint8Array(await response.arrayBuffer());
        if (buf.byteLength > maxBytes) {
          throw new Error(`响应体超出限制 (${buf.byteLength} > ${maxBytes} bytes)`);
        }
        merged = buf;
      } else {
        const reader = body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
              await reader.cancel();
              throw new Error(`响应体超出限制 (> ${maxBytes} bytes)`);
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }

        merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
      }

      const text = decodeBytes(merged, response.headers.get('content-type'));
      return {
        text,
        headers: response.headers,
        status: response.status,
      };
    } catch (err) {
      lastError = err;
      // Do not retry non-retryable HTTP errors, response size errors, or caller cancellations
      if (
        err instanceof HttpStatusError ||
        (err instanceof Error && err.message.startsWith('响应体超出限制')) ||
        callerSignal?.aborted ||
        attempt >= maxAttempts
      ) {
        throw err;
      }
      await sleep(retryDelayMs * attempt);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unknown fetch error');
}

export function formatErrorMessage(err: unknown, maxLen = 500): string {
  const raw =
    err instanceof Error ? err.message || err.name : String(err ?? 'Unknown error');
  return truncateText(raw, maxLen) ?? 'Unknown error';
}
