import { and, desc, eq, lt, notInArray } from 'drizzle-orm';
import cron from 'node-cron';
import { runAiEnrich } from './ai/enrich.ts';
import { config } from './config.ts';
import { db } from './db/index.ts';
import { syncRuns } from './db/schema.ts';
import { syncGithubTrends } from './sync/github/index.ts';
import { syncNews } from './sync/news/index.ts';
import { SyncAlreadyRunningError } from './sync/runner.ts';

export interface CronHandle {
  stop: () => void;
}

const SYNC_RUN_RETENTION_DAYS = 30;
const SYNC_RUN_MIN_KEEP_PER_JOB = 50;

/**
 * 清理 30 天前的 sync_runs，但每个 job_name 至少保留最新 50 条记录。
 */
export function cleanupOldSyncRuns(now = Date.now()): number {
  const cutoffMs = now - SYNC_RUN_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const jobs = ['news', 'github', 'ai'] as const;
  let deletedTotal = 0;

  for (const jobName of jobs) {
    const keepRows = db
      .select({ id: syncRuns.id })
      .from(syncRuns)
      .where(eq(syncRuns.jobName, jobName))
      .orderBy(desc(syncRuns.startedAt), desc(syncRuns.id))
      .limit(SYNC_RUN_MIN_KEEP_PER_JOB)
      .all();

    const keepIds = keepRows.map((r) => r.id);
    const condition =
      keepIds.length > 0
        ? and(
            eq(syncRuns.jobName, jobName),
            lt(syncRuns.startedAt, cutoffMs),
            notInArray(syncRuns.id, keepIds),
          )
        : and(eq(syncRuns.jobName, jobName), lt(syncRuns.startedAt, cutoffMs));

    const result = db.delete(syncRuns).where(condition).run();
    deletedTotal += result.changes;
  }

  return deletedTotal;
}

export function startCronJobs(): CronHandle {
  if (!config.enableCron) {
    console.log('[cron] Disabled (ENABLE_CRON=false)');
    return { stop: () => {} };
  }

  console.log(`[cron] Scheduling sync jobs (timezone=${config.syncTz})`);

  const newsTask = cron.schedule(
    '0 */6 * * *',
    async () => {
      try {
        const run = await syncNews();
        console.log(
          `[cron:news] status=${run.status} fetched=${run.fetchedCount} saved=${run.savedCount}`,
        );
      } catch (err) {
        if (err instanceof SyncAlreadyRunningError) {
          console.log('[cron:news] Skipped: already running');
          return;
        }
        console.error('[cron:news] Unexpected error:', err);
      }
    },
    { timezone: config.syncTz, noOverlap: true },
  );

  const githubTask = cron.schedule(
    '30 8 * * *',
    async () => {
      try {
        const run = await syncGithubTrends();
        console.log(
          `[cron:github] status=${run.status} fetched=${run.fetchedCount} saved=${run.savedCount}`,
        );
      } catch (err) {
        if (err instanceof SyncAlreadyRunningError) {
          console.log('[cron:github] Skipped: already running');
          return;
        }
        console.error('[cron:github] Unexpected error:', err);
      }
    },
    { timezone: config.syncTz, noOverlap: true },
  );

  // 错峰运行 AI 加工（每 2 小时第 15 分钟）
  const aiTask = cron.schedule(
    '15 */2 * * *',
    async () => {
      try {
        const run = await runAiEnrich();
        console.log(
          `[cron:ai] status=${run.status} fetched=${run.fetchedCount} saved=${run.savedCount}`,
        );
      } catch (err) {
        if (err instanceof SyncAlreadyRunningError) {
          console.log('[cron:ai] Skipped: already running');
          return;
        }
        console.error('[cron:ai] Unexpected error:', err);
      }
    },
    { timezone: config.syncTz, noOverlap: true },
  );

  // 每日凌晨 4 点清理过期 sync_runs
  const cleanupTask = cron.schedule(
    '0 4 * * *',
    () => {
      try {
        const deleted = cleanupOldSyncRuns();
        if (deleted > 0) {
          console.log(`[cron:cleanup] Deleted ${deleted} old sync_runs rows`);
        }
      } catch (err) {
        console.error('[cron:cleanup] Unexpected error:', err);
      }
    },
    { timezone: config.syncTz, noOverlap: true },
  );

  return {
    stop: () => {
      void newsTask.stop();
      void githubTask.stop();
      void aiTask.stop();
      void cleanupTask.stop();
    },
  };
}
