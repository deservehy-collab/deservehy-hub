import type { NewsItem } from '@hub/shared';

/** Round-robin interleave items across sourceId groups so the "全部" view avoids single-source flooding. */
export function interleaveBySource(items: NewsItem[]): NewsItem[] {
  if (items.length <= 2) return items;

  const groups = new Map<number, NewsItem[]>();
  const order: number[] = [];

  for (const item of items) {
    let list = groups.get(item.sourceId);
    if (!list) {
      list = [];
      groups.set(item.sourceId, list);
      order.push(item.sourceId);
    }
    list.push(item);
  }

  if (order.length <= 1) return items;

  const result: NewsItem[] = [];
  let round = 0;
  let remaining = items.length;

  while (remaining > 0) {
    for (const sourceId of order) {
      const list = groups.get(sourceId);
      const next = list?.[round];
      if (next) {
        result.push(next);
        remaining -= 1;
      }
    }
    round += 1;
  }

  return result;
}

const shanghaiTimeHMFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const shanghaiCompactSyncFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatTimeHM(ms: number | null | undefined): string {
  if (!ms) return '--:--';
  return shanghaiTimeHMFormatter.format(new Date(ms));
}

export function formatCompactSync(ms: number | null | undefined): string {
  if (!ms) return '--/-- --:--';
  return shanghaiCompactSyncFormatter.format(new Date(ms)).replace(/-/g, '/');
}

export function shortenSourceName(name: string | undefined): string {
  if (!name) return '资讯';
  if (name === '中新网要闻导读') return '中新网';
  if (name === '天聚数行国内新闻') return '天聚国内';
  return name;
}
