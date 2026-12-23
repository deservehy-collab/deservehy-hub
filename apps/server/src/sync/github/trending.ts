import { fetchTextWithLimit, stripHtmlAndTruncate } from '../utils.ts';

const GITHUB_TRENDING_WEEKLY_URL = 'https://github.com/trending?since=weekly';

export interface ParsedTrendingRepo {
  repoFullName: string;
  repoUrl: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  starsDelta: number | null;
}

function parseFormattedInt(raw: string | undefined | null): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d]/g, '');
  if (!cleaned) return 0;
  const num = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(num) && num >= 0 ? num : 0;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 纯函数解析 GitHub Trending 页面 HTML（zero-dependency），提取近期爆火仓库及本周新增 Star 数。
 */
export function parseGithubTrendingHtml(
  html: string,
  limit = 10,
): ParsedTrendingRepo[] {
  const articles =
    html.match(/<article[^>]*class="[^"]*\bBox-row\b[^"]*"[^>]*>[\s\S]*?<\/article>/gi) ??
    [];
  const results: ParsedTrendingRepo[] = [];
  const seen = new Set<string>();

  for (const article of articles) {
    // 1. Repository full_name from heading link
    const headingMatch = article.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    if (!headingMatch?.[1]) continue;
    const repoLinkMatch = headingMatch[1].match(
      /href="\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"/i,
    );
    const repoFullName = repoLinkMatch?.[1]?.trim();
    if (!repoFullName) continue;

    const lowerName = repoFullName.toLowerCase();
    if (seen.has(lowerName)) continue;
    seen.add(lowerName);

    // 2. Description (strip tags & decode entities, <=300 chars)
    const descMatch = article.match(
      /<p[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
    );
    const description = descMatch?.[1]
      ? stripHtmlAndTruncate(descMatch[1], 300)
      : null;

    // 3. Language
    const langMatch = article.match(
      /itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/i,
    );
    const language = langMatch?.[1]
      ? stripHtmlAndTruncate(langMatch[1], 50)
      : null;

    // 4. Total stars & forks
    const escapedPath = escapeRegExp(repoFullName);
    const starsMatch = article.match(
      new RegExp(`href="\\/${escapedPath}\\/stargazers"[^>]*>[\\s\\S]*?([\\d,]+)\\s*<\\/a>`, 'i'),
    );
    const forksMatch = article.match(
      new RegExp(`href="\\/${escapedPath}\\/forks"[^>]*>[\\s\\S]*?([\\d,]+)\\s*<\\/a>`, 'i'),
    );
    const stars = parseFormattedInt(starsMatch?.[1]);
    const forks = parseFormattedInt(forksMatch?.[1]);

    // 5. Stars gained this week / today
    const deltaMatch = article.match(
      /([\d,]+)\s+stars\s+(?:this\s+week|today)/i,
    );
    const starsDelta = deltaMatch?.[1]
      ? parseFormattedInt(deltaMatch[1])
      : null;

    results.push({
      repoFullName,
      repoUrl: `https://github.com/${repoFullName}`,
      description,
      language,
      stars,
      forks,
      starsDelta,
    });

    if (results.length >= limit) break;
  }

  return results;
}

export async function fetchGithubTrendingWeekly(
  options: {
    limit?: number;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    retryDelayMs?: number;
  } = {},
): Promise<ParsedTrendingRepo[]> {
  const { text } = await fetchTextWithLimit(GITHUB_TRENDING_WEEKLY_URL, {
    headers: {
      'User-Agent': 'personal-hub-bot/1.0',
      Accept: 'text/html',
    },
    timeoutMs: options.timeoutMs ?? 12_000,
    maxBytes: 2 * 1024 * 1024,
    retries: 1,
    retryDelayMs: options.retryDelayMs ?? 800,
    fetchImpl: options.fetchImpl,
  });

  const parsed = parseGithubTrendingHtml(text, options.limit ?? 10);
  if (parsed.length === 0) {
    throw new Error('GitHub Trending 页面未解析出任何仓库（页面结构可能已变化）');
  }
  return parsed;
}
