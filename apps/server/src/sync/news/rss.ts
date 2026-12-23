import { parseFeed } from 'feedsmith';
import type { SourceRow } from '../../db/schema.ts';
import {
  fetchTextWithLimit,
  parseTimestampMs,
  stripHtmlAndTruncate,
  truncateText,
} from '../utils.ts';
import type { FetchedNewsCandidate, NewsAdapterResult } from './types.ts';

function pickAtomLink(
  links: Array<{ href?: string; rel?: string; type?: string }> | undefined,
): string | null {
  if (!links || links.length === 0) return null;
  const alt = links.find((l) => l.href && (!l.rel || l.rel === 'alternate'));
  return alt?.href ?? links.find((l) => Boolean(l.href))?.href ?? null;
}

export async function fetchRssSource(
  source: SourceRow,
): Promise<NewsAdapterResult> {
  const { text } = await fetchTextWithLimit(source.url, {
    headers: {
      'User-Agent': 'personal-hub-bot/1.0',
      Accept:
        'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    },
  });

  const parsed = parseFeed(text);
  const now = Date.now();
  const candidates: FetchedNewsCandidate[] = [];

  if (parsed.format === 'rss') {
    for (const item of parsed.feed.items ?? []) {
      const link = item.link?.trim() || item.guid?.value?.trim();
      const title = truncateText(item.title, 240);
      if (!link || !title) continue;

      const summary = stripHtmlAndTruncate(item.description, 300);
      const publishedAt = parseTimestampMs(
        item.pubDate ?? item.dc?.dates?.[0],
        now,
      );

      candidates.push({
        originalUrl: link,
        title,
        summary,
        extraUrl: null,
        score: null,
        publishedAt,
      });
    }
  } else if (parsed.format === 'atom') {
    for (const entry of parsed.feed.entries ?? []) {
      const link = pickAtomLink(entry.links) ?? entry.id?.trim();
      const title = truncateText(entry.title?.value, 240);
      if (!link || !title) continue;

      const summary = stripHtmlAndTruncate(
        entry.summary?.value ?? entry.content?.value,
        300,
      );
      const publishedAt = parseTimestampMs(entry.published ?? entry.updated, now);

      candidates.push({
        originalUrl: link,
        title,
        summary,
        extraUrl: null,
        score: null,
        publishedAt,
      });
    }
  } else if (parsed.format === 'rdf') {
    for (const item of parsed.feed.items ?? []) {
      const link = item.link?.trim();
      const title = truncateText(item.title, 240);
      if (!link || !title) continue;

      const summary = stripHtmlAndTruncate(item.description, 300);
      const publishedAt = parseTimestampMs(item.dc?.dates?.[0], now);

      candidates.push({
        originalUrl: link,
        title,
        summary,
        extraUrl: null,
        score: null,
        publishedAt,
      });
    }
  } else if (parsed.format === 'json') {
    for (const item of parsed.feed.items ?? []) {
      const link = item.url?.trim() ?? item.external_url?.trim();
      const title = truncateText(item.title, 240);
      if (!link || !title) continue;

      const summary = stripHtmlAndTruncate(
        item.summary ?? item.content_text ?? item.content_html,
        300,
      );
      const publishedAt = parseTimestampMs(
        item.date_published ?? item.date_modified,
        now,
      );

      candidates.push({
        originalUrl: link,
        title,
        summary,
        extraUrl: null,
        score: null,
        publishedAt,
      });
    }
  }

  return {
    items: candidates.slice(0, source.fetchLimit),
  };
}
