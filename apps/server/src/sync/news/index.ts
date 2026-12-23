import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { newsItems, sources, type SourceRow } from '../../db/schema.ts';
import { runSyncJob } from '../runner.ts';
import {
  formatBatchDate,
  formatErrorMessage,
  hashUrl,
  normalizeUrl,
  truncateText,
} from '../utils.ts';
import { fetchHnAlgoliaSource } from './hnAlgolia.ts';
import { fetchRssSource } from './rss.ts';
import { fetchTianapiSource } from './tianapi.ts';
import type { NewsAdapterResult } from './types.ts';

async function runAdapter(source: SourceRow): Promise<NewsAdapterResult> {
  switch (source.adapterType) {
    case 'rss':
      return fetchRssSource(source);
    case 'hn_algolia':
      return fetchHnAlgoliaSource(source);
    case 'tianapi':
      return fetchTianapiSource(source);
  }
}

export async function syncNews() {
  return runSyncJob('news', async () => {
    const enabledSources = db
      .select()
      .from(sources)
      .where(eq(sources.isEnabled, true))
      .all();

    if (enabledSources.length === 0) {
      return {
        status: 'success',
        fetchedCount: 0,
        savedCount: 0,
        errorMsg: 'No enabled news sources',
      };
    }

    const settled = await Promise.allSettled(
      enabledSources.map((source) => runAdapter(source)),
    );

    const now = Date.now();
    const batchDate = formatBatchDate(now);
    let fetchedCount = 0;
    let savedCount = 0;
    let failedCount = 0;
    let activeCount = 0;
    const notes: string[] = [];

    for (let i = 0; i < enabledSources.length; i++) {
      const source = enabledSources[i]!;
      const outcome = settled[i]!;

      if (outcome.status === 'rejected') {
        failedCount++;
        activeCount++;
        const errMsg = formatErrorMessage(outcome.reason, 500);
        console.error(`[sync:news] Source "${source.name}" failed: ${errMsg}`);
        notes.push(`${source.name}: ${errMsg}`);

        db.update(sources)
          .set({ lastError: errMsg })
          .where(eq(sources.id, source.id))
          .run();
        continue;
      }

      const result = outcome.value;
      if (result.skippedReason) {
        notes.push(`${source.name}: ${result.skippedReason}`);
        db.update(sources)
          .set({ lastError: null })
          .where(eq(sources.id, source.id))
          .run();
        continue;
      }

      activeCount++;
      fetchedCount += result.items.length;
      let sourceSaved = 0;

      for (const candidate of result.items) {
        const normalizedUrl = normalizeUrl(candidate.originalUrl);
        if (!normalizedUrl) continue;

        const urlHash = hashUrl(normalizedUrl);
        const extraUrl = candidate.extraUrl
          ? normalizeUrl(candidate.extraUrl)
          : null;

        const info = db
          .insert(newsItems)
          .values({
            sourceId: source.id,
            region: source.region,
            batchDate,
            originalUrl: normalizedUrl,
            urlHash,
            title: candidate.title,
            summary: truncateText(candidate.summary, 300),
            extraUrl,
            score: candidate.score,
            publishedAt: candidate.publishedAt,
            createdAt: now,
            aiStatus: 'pending',
          })
          .onConflictDoNothing({ target: newsItems.urlHash })
          .run();

        if (info.changes > 0) {
          sourceSaved++;
          savedCount++;
        }
      }

      db.update(sources)
        .set({ lastFetchedAt: now, lastError: null })
        .where(eq(sources.id, source.id))
        .run();

      console.log(
        `[sync:news] Source "${source.name}": fetched=${result.items.length}, saved=${sourceSaved}`,
      );
    }

    let status: 'success' | 'partial' | 'failed' = 'success';
    if (activeCount > 0 && failedCount === activeCount) {
      status = 'failed';
    } else if (failedCount > 0) {
      status = 'partial';
    }

    return {
      status,
      fetchedCount,
      savedCount,
      errorMsg: notes.length > 0 ? notes.join('; ') : null,
    };
  });
}
