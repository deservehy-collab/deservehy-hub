# 项目：个人资讯与展示网站（MVP 最小版本）

## 1. 目标与边界
- 做一个轻量、简洁的个人网站，包含三大独立板块：**新闻（区分国内 / 国外）**、**GitHub 热点**、**关于与项目**。
- 目标部署环境为 **2 核 2G 内存 Linux 服务器**，严格保持单 Node.js 进程轻量化，不引入 Redis、MySQL、Elasticsearch 或向量数据库。
- **MVP 原则**：先用纯代码定时抓取管道把数据流和页面跑通，**暂不接入大模型 API、暂不做登录页与复杂管理后台、暂不做全文抓取或用户评论注册**。

## 2. 技术栈（pnpm Monorepo）
- 运行环境：**Node.js 26 LTS**
- `apps/web`：**React 19** + **Vite 8** + **Tailwind CSS v4**（构建为纯静态资源，可由 Hono 或 Nginx 托管）
- `apps/server`：**Hono v5** + `@hono/node-server` + `node-cron` + **Feedsmith**（RSS/Atom 解析）
- `packages/shared`：**Zod v4**（前后端共享校验 Schema、枚举与类型）
- 数据库：**SQLite**（`better-sqlite3`）+ **Drizzle ORM `0.45.x`**（启动时开启 `journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON`）
- 如对 Hono v5 / Drizzle / Feedsmith / Tailwind v4 的当前写法不确定，先查官方文档或对应 `llms.txt`（如 `https://hono.dev/llms.txt`、`https://orm.drizzle.team/llms.txt`），不要凭旧版记忆硬写。

## 3. 页面规划（共 3 个路由，导航保持极简）
1. **`/` 新闻首页**
   - 顶部支持切换：**全部 / 国内 / 国外** + 日期切换（按 `Asia/Shanghai`）+ 关键词搜索。
   - 展示紧凑资讯卡片：标题、简短摘要（没有摘要的源如 Hacker News 不强行补内容，仅展示标题、热度分数和原文/讨论链接）、来源徽章、国内/国外标签、发布时间与外链。
   - 页面角落展示最近一次成功抓取时间。
2. **`/github` GitHub 热点（与新闻分开）**
   - 支持按日期查看与语言/关键词筛选。
   - 每条仓库卡片展示：`owner/repo`、一句话原始简介、主要语言、Star / Fork 数、License、Topics 标签、最近推送时间与直达 GitHub 外链。
3. **`/about` 关于与项目**
   - 个人简介、技术栈标签与项目卡片列表（首批种子可先放 `assistant` 和本站自身，支持后续增补）。

## 4. 数据库表设计（共 5 张，单文件 SQLite）
1. **`sources`**（可配置新闻源）
   - `id`, `name`, `region` (`'domestic' | 'international'`), `adapterType` (`'rss' | 'hn_algolia' | 'tianapi'`), `url`, `isEnabled`, `fetchLimit`, `lastFetchedAt`, `lastError`
2. **`news_items`**（新闻条目，绝不存全文 HTML）
   - `id`, `sourceId` (FK), `region`, `batchDate` (`YYYY-MM-DD`, UTC+8), `originalUrl`, `urlHash` (UNIQUE), `title`, `summary` (去除 HTML 标签后截断至 <=300 字符), `extraUrl` (如 HN 讨论帖链接，可空), `score` (如 HN 点赞数，可空), `publishedAt` (UTC ms), `createdAt` (UTC ms)
   - 预留 V2 可空字段：`titleZh`, `summaryZh`, `aiStatus`（MVP 留空即可）
   - 索引：`(batchDate, region, publishedAt)`
3. **`github_trends`**（GitHub 每日热点快照）
   - `id`, `batchDate` (`YYYY-MM-DD`, UTC+8), `rank`, `repoFullName`, `repoUrl`, `description` (截断至 <=300 字符), `language`, `stars`, `forks`, `license`, `topicsJson`, `pushedAt`, `createdAt`
   - 唯一约束：`UNIQUE(repoFullName, batchDate)`；索引：`(batchDate, rank)`
   - 预留 V2 可空字段：`summaryZh`, `worthReason`
4. **`projects`**（个人项目展示）
   - `id`, `slug` (UNIQUE), `title`, `tagline`, `description`, `techStackJson`, `repoUrl`, `demoUrl`, `sortOrder`, `isVisible`
5. **`sync_runs`**（抓取运行记录）
   - `id`, `jobName` (`'news' | 'github'`), `status` (`'running' | 'success' | 'partial' | 'failed'`), `fetchedCount`, `savedCount`, `durationMs`, `errorMsg` (截断 <=1000 字符), `startedAt`, `finishedAt`

## 5. 数据源与抓取管道（纯代码，无 AI）
### 首批 6 个新闻源（写入 `seed.ts`）
- **国内（`domestic`）**
  1. 中新网要闻导读（`rss`）：`https://www.chinanews.com.cn/rss/importnews.xml`
  2. Solidot（`rss`）：`https://www.solidot.org/index.rss`
  3. 天聚数行国内新闻（`tianapi`）：`https://apis.tianapi.com/guonei/index`（请求时从 `.env` 读取 `TIANAPI_KEY` 拼入 `key` 查询参数；**若未配置 Key 则自动跳过并在运行日志里注明，不要报错中止整批任务**）
- **国外（`international`）**
  4. BBC News World（`rss`）：`https://feeds.bbci.co.uk/news/world/rss.xml`
  5. Hacker News（`hn_algolia`）：`https://hn.algolia.com/api/v1/search_by_date`（参数 `tags=story`、`numericFilters=points>=100,created_at_i>{48h前}`、`hitsPerPage=20`；同时保存讨论链接 `https://news.ycombinator.com/item?id={objectID}` 到 `extraUrl` 和 `points` 到 `score`）
  6. Quanta Magazine（`rss`）：`https://www.quantamagazine.org/feed/`

### GitHub 热点源
- 接口：`GET https://api.github.com/search/repositories`
- 默认查询：近 7 天创建、`stars:>=30 archived:false fork:false`、`sort=stars&order=desc&per_page=15`，本地简单过滤无描述仓库后保留前 10 个写入 `github_trends`。
- 必须携带请求头 `Accept: application/vnd.github+json` 和 `User-Agent: personal-hub-bot/1.0`；若配置了 `GITHUB_TOKEN` 则附带 `Authorization: Bearer ...`；读取并检查响应头 `X-RateLimit-Remaining`。

### 管道与容错规则
- 统一在 `apps/server/src/sync/` 下拆分：`runner.ts`（内存并发锁、耗时与 `sync_runs` 记录）、`news/`（RSS / HN Algolia / TianAPI 适配器 + URL 规范化去重）、`github/`。
- URL 去重：去掉 `utm_*`、`ref`、`source`、`fbclid` 参数和末尾 `/` 后做 SHA-256 得到 `urlHash`，撞库直接跳过。
- 时间规范：时间戳统一存 UTC 毫秒；`batchDate` 统一按 `Asia/Shanghai` (UTC+8) 计算。
- 单源容错：所有外部 `fetch` 统一配 `AbortSignal.timeout(12000)` 和响应体大小保护；单个源超时/失败只记录该源 `lastError`，并将本批 `sync_runs.status` 标为 `partial`，绝不拖垮其他源。
- 调度：提供 CLI 手动调试命令 `pnpm --filter server run sync:news`、`pnpm --filter server run sync:github`；`node-cron` 由环境变量 `ENABLE_CRON=true/false` 控制（默认 `false`，避免本地开发乱跑）。

## 6. API 接口契约（仅查库，不触发实时抓取）
- `GET /api/news`：支持 `region` (`all|domestic|international`)、`date`、`q`（参数化 `LIKE` 查询）、`page`、`limit`（默认 20，最大 50）
- `GET /api/news/dates`：返回近期有数据的 `batchDate` 列表与条数
- `GET /api/github/trends`：支持 `date`、`language`、`q`
- `GET /api/projects`：返回可见项目列表
- `GET /api/meta`：返回 `news` 与 `github` 最近一次成功同步时间、各启用源的健康状态摘要
- `POST /api/sync/:job`（`job` 为 `news` 或 `github`）：校验 `Authorization: Bearer ${ADMIN_TOKEN}`（若 `ADMIN_TOKEN` 未配置则直接返回 403/503 禁用），受并发锁保护，用于手动触发一次同步

## 7. 安全与 `.env.example`
- 前端外链统一校验只允许 `http:` / `https:` 协议，统一添加 `target="_blank" rel="noopener noreferrer"`；标题和摘要一律纯文本渲染，禁止 `dangerouslySetInnerHTML`。
- 仓库只提交 `.env.example`：
```env
PORT=3000
DATABASE_URL=./data/app.db
ENABLE_CRON=false
SYNC_TZ=Asia/Shanghai
ADMIN_TOKEN=
GITHUB_TOKEN=
TIANAPI_KEY=
```

## 8. 暂不做（留待 V2，本轮请勿提前实现）
- 免费大模型 API 翻译与摘要（英文新闻标题翻译、GitHub README 解读）
- 网页端 `/admin` 登录后台、收藏与站长一句话备注
- SQLite FTS5 全文搜索、新闻事件聚类归并、`rss.xml`
- GitHub Actions `push` 定时推送模式（若后续部署在国内机房连不上海外源时再加）

## 9. 分步执行计划（每做完一步停下汇报，不要一次写完）
- **Step 1**：搭建 `pnpm` Monorepo 骨架、`packages/shared` Zod Schema、`apps/server` Drizzle 5 张表结构、迁移/建表逻辑、`seed.ts`（6 个新闻源 + 示例项目条目）及 `.env.example`。
- **Step 2**：实现 `apps/server/src/sync/` 抓取与去重管道 + CLI 命令（`sync:news` / `sync:github`），本地运行验证数据成功写入 SQLite。
- **Step 3**：实现 Hono v5 API 接口、`ADMIN_TOKEN` 保护的手动同步路由及 `ENABLE_CRON` 开关。
- **Step 4**：实现 React 19 + Vite 8 + Tailwind v4 的 3 个页面（现代清爽卡片风、适配桌面和移动端），完成前后端联调验证。
