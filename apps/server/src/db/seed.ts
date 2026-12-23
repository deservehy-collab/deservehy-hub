import path from 'node:path';
import { count } from 'drizzle-orm';
import { closeDatabase, db, dbPath } from './index.ts';
import {
  projects,
  sources,
  type NewProjectRow,
  type NewSourceRow,
} from './schema.ts';

const INITIAL_SOURCES: NewSourceRow[] = [
  // 国内 (domestic)
  {
    name: '中新网要闻导读',
    region: 'domestic',
    adapterType: 'rss',
    url: 'https://www.chinanews.com.cn/rss/importnews.xml',
    isEnabled: true,
    fetchLimit: 20,
  },
  {
    name: 'Solidot',
    region: 'domestic',
    adapterType: 'rss',
    url: 'https://www.solidot.org/index.rss',
    isEnabled: true,
    fetchLimit: 20,
  },
  {
    name: '天聚数行国内新闻',
    region: 'domestic',
    adapterType: 'tianapi',
    url: 'https://apis.tianapi.com/guonei/index',
    isEnabled: true,
    fetchLimit: 20,
  },
  // 国外 (international)
  {
    name: 'BBC News World',
    region: 'international',
    adapterType: 'rss',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    isEnabled: true,
    fetchLimit: 20,
  },
  {
    name: 'Hacker News',
    region: 'international',
    adapterType: 'hn_algolia',
    url: 'https://hn.algolia.com/api/v1/search_by_date',
    isEnabled: true,
    fetchLimit: 20,
  },
  {
    name: 'Quanta Magazine',
    region: 'international',
    adapterType: 'rss',
    url: 'https://www.quantamagazine.org/feed/',
    isEnabled: true,
    fetchLimit: 20,
  },
];

const INITIAL_PROJECTS: NewProjectRow[] = [
  {
    slug: 'assistant',
    title: '个人助手 (assistant)',
    tagline:
      '零第三方框架的 Android 个人效率工具（原生 WebView 壳 + 纯前端单页，数据全存本机）',
    description:
      '包含今日概览、任务与重复提醒、纯文本笔记、农历日历与倒数日、通知栏常驻任务，以及链接收件箱和抖音/B站无水印视频图片解析等本地工具。',
    techStackJson: JSON.stringify([
      'Android',
      'Java',
      'WebView',
      'JavaScript',
      'HTML/CSS',
    ]),
    repoUrl: 'https://github.com/deservehy-collab/assistant',
    demoUrl: null,
    sortOrder: 1,
    isVisible: true,
  },
  {
    slug: 'deservehy-hub',
    title: 'deservehy-hub',
    tagline: '轻量个人资讯与项目展示网站（本站）',
    description:
      '基于 pnpm Monorepo 构建的单进程轻量站点，包含国内外新闻聚合、GitHub 每日热点与个人项目展示，使用 SQLite 存储数据。',
    techStackJson: JSON.stringify([
      'React 19',
      'Vite 8',
      'Tailwind CSS v4',
      'Hono v5',
      'Drizzle ORM',
      'SQLite',
      'Zod v4',
    ]),
    repoUrl: null,
    demoUrl: null,
    sortOrder: 2,
    isVisible: true,
  },
];

export function runSeed(): { sourceCount: number; projectCount: number } {
  db.insert(sources)
    .values(INITIAL_SOURCES)
    .onConflictDoNothing({ target: sources.url })
    .run();

  db.insert(projects)
    .values(INITIAL_PROJECTS)
    .onConflictDoNothing({ target: projects.slug })
    .run();

  const [sourceRow] = db.select({ value: count() }).from(sources).all();
  const [projectRow] = db.select({ value: count() }).from(projects).all();

  return {
    sourceCount: sourceRow?.value ?? 0,
    projectCount: projectRow?.value ?? 0,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === import.meta.filename;

if (isMain) {
  try {
    const result = runSeed();
    console.log(
      `[db:seed] Completed on ${dbPath} (sources=${result.sourceCount}, projects=${result.projectCount})`,
    );
  } finally {
    closeDatabase();
  }
}
