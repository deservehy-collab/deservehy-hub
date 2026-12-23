import { z } from 'zod';
import type { SourceRow } from '../../db/schema.ts';
import {
  fetchTextWithLimit,
  parseTimestampMs,
  truncateText,
} from '../utils.ts';
import type { FetchedNewsCandidate, NewsAdapterResult } from './types.ts';

const hnAlgoliaResponseSchema = z.object({
  hits: z.array(
    z.object({
      objectID: z.string(),
      title: z.string().nullable().optional(),
      url: z.string().nullable().optional(),
      points: z.number().nullable().optional(),
      created_at_i: z.number().nullable().optional(),
      created_at: z.string().nullable().optional(),
    }),
  ),
});

export async function fetchHnAlgoliaSource(
  source: SourceRow,
): Promise<NewsAdapterResult> {
  const endpoint = new URL(source.url);
  const cutoffSec = Math.floor(Date.now() / 1000) - 48 * 3600;
  endpoint.searchParams.set('tags', 'story');
  endpoint.searchParams.set(
    'numericFilters',
    `points>=100,created_at_i>${cutoffSec}`,
  );
  endpoint.searchParams.set('hitsPerPage', String(source.fetchLimit));

  const { text } = await fetchTextWithLimit(endpoint.toString(), {
    headers: {
      'User-Agent': 'personal-hub-bot/1.0',
      Accept: 'application/json',
    },
  });

  const parsed = hnAlgoliaResponseSchema.parse(JSON.parse(text));
  const now = Date.now();
  const items: FetchedNewsCandidate[] = [];

  for (const hit of parsed.hits) {
    const title = truncateText(hit.title, 240);
    if (!title) continue;

    const discussionUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID)}`;
    const originalUrl = hit.url?.trim() || discussionUrl;
    const score =
      typeof hit.points === 'number' && Number.isFinite(hit.points)
        ? Math.round(hit.points)
        : null;
    const publishedAt = parseTimestampMs(
      hit.created_at_i ?? hit.created_at,
      now,
    );

    items.push({
      originalUrl,
      title,
      summary: null,
      extraUrl: discussionUrl,
      score,
      publishedAt,
    });
  }

  return {
    items: items.slice(0, source.fetchLimit),
  };
}
