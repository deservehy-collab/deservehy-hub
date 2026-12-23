import type { NewsItem } from '@hub/shared';
import { getNews, getNewsById } from './api';

const STORAGE_KEY = 'deservehy_news_cache_v1';
const MAX_CACHED_ITEMS = 120;

const memoryCache = new Map<number, NewsItem>();
let hydrated = false;

function hydrateFromStorage() {
  if (hydrated) return;
  hydrated = true;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const entry of parsed) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as NewsItem).id === 'number'
      ) {
        const item = entry as NewsItem;
        memoryCache.set(item.id, item);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistToStorage() {
  try {
    const recent = Array.from(memoryCache.values()).slice(-MAX_CACHED_ITEMS);
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(recent));
  } catch {
    // ignore storage quota errors
  }
}

export function cacheNewsItems(items: NewsItem[]) {
  if (items.length === 0) return;
  hydrateFromStorage();
  for (const item of items) {
    memoryCache.set(item.id, item);
  }
  persistToStorage();
}

export function getCachedNewsItem(id: number): NewsItem | null {
  try {
    const histState = window.history.state as { item?: NewsItem } | null;
    if (histState?.item && histState.item.id === id) {
      memoryCache.set(id, histState.item);
      return histState.item;
    }
  } catch {
    // ignore history state errors
  }

  hydrateFromStorage();
  return memoryCache.get(id) ?? null;
}

export async function resolveNewsItemById(
  id: number,
  signal?: AbortSignal,
): Promise<{ item: NewsItem | null; related: NewsItem[] }> {
  let item = getCachedNewsItem(id);

  // 未命中缓存或希望拿到最新 AI 译文时，直接调用 GET /api/news/:id
  if (!item || item.aiStatus !== 'done') {
    try {
      const detail = await getNewsById(id, signal);
      item = detail.item;
      cacheNewsItems([item]);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (!item) {
        if (err instanceof Error && err.message.includes('不存在')) {
          return { item: null, related: [] };
        }
        throw err;
      }
    }
  }

  let related: NewsItem[] = [];
  if (item) {
    try {
      const res = await getNews(
        { region: 'all', date: item.batchDate, page: 1, limit: 20 },
        signal,
      );
      cacheNewsItems(res.items);
      related = res.items.filter((x) => x.id !== id).slice(0, 6);
    } catch {
      related = Array.from(memoryCache.values())
        .filter((x) => x.id !== id)
        .slice(0, 6);
    }
  }

  return { item, related };
}
