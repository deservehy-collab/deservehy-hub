import { z } from 'zod';
import { config } from '../../config.ts';
import type { SourceRow } from '../../db/schema.ts';
import {
  fetchTextWithLimit,
  parseTimestampMs,
  stripHtmlAndTruncate,
  truncateText,
} from '../utils.ts';
import type { FetchedNewsCandidate, NewsAdapterResult } from './types.ts';

const tianapiResponseSchema = z.object({
  code: z.number(),
  msg: z.string().optional(),
  result: z
    .object({
      newslist: z
        .array(
          z.object({
            title: z.string().optional(),
            description: z.string().nullable().optional(),
            url: z.string().optional(),
            ctime: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export async function fetchTianapiSource(
  source: SourceRow,
): Promise<NewsAdapterResult> {
  if (!config.tianapiKey) {
    const reason = 'TIANAPI_KEY 未配置，已跳过';
    console.log(`[sync:news] Skipping "${source.name}": ${reason}`);
    return { items: [], skippedReason: reason };
  }

  const endpoint = new URL(source.url);
  endpoint.searchParams.set('key', config.tianapiKey);
  endpoint.searchParams.set('num', String(source.fetchLimit));

  const { text } = await fetchTextWithLimit(endpoint.toString(), {
    headers: {
      'User-Agent': 'personal-hub-bot/1.0',
      Accept: 'application/json',
    },
  });

  const parsed = tianapiResponseSchema.parse(JSON.parse(text));
  if (parsed.code !== 200) {
    throw new Error(`TianAPI code=${parsed.code} msg=${parsed.msg ?? 'unknown'}`);
  }

  const now = Date.now();
  const items: FetchedNewsCandidate[] = [];

  for (const row of parsed.result?.newslist ?? []) {
    const title = truncateText(row.title, 240);
    const originalUrl = row.url?.trim();
    if (!title || !originalUrl) continue;

    // TianAPI ctime is usually Asia/Shanghai "YYYY-MM-DD HH:mm:ss"
    const normalizedCtime =
      row.ctime && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(row.ctime.trim())
        ? `${row.ctime.trim().replace(' ', 'T')}+08:00`
        : row.ctime;

    items.push({
      originalUrl,
      title,
      summary: stripHtmlAndTruncate(row.description, 300),
      extraUrl: null,
      score: null,
      publishedAt: parseTimestampMs(normalizedCtime, now),
    });
  }

  return {
    items: items.slice(0, source.fetchLimit),
  };
}
