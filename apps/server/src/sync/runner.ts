import { eq } from 'drizzle-orm';
import type { SyncJobName } from '@hub/shared';
import { db } from '../db/index.ts';
import { syncRuns, type SyncRunRow } from '../db/schema.ts';
import { formatErrorMessage, truncateText } from './utils.ts';

export class SyncAlreadyRunningError extends Error {
  readonly jobName: SyncJobName;

  constructor(jobName: SyncJobName) {
    super(`Sync job "${jobName}" is already running`);
    this.name = 'SyncAlreadyRunningError';
    this.jobName = jobName;
  }
}

export interface SyncWorkerResult {
  status: 'success' | 'partial' | 'failed';
  fetchedCount: number;
  savedCount: number;
  errorMsg?: string | null;
  metaJson?: string | null;
}

const runningJobs = new Set<SyncJobName>();

export function isJobRunning(jobName: SyncJobName): boolean {
  return runningJobs.has(jobName);
}

export async function runSyncJob(
  jobName: SyncJobName,
  worker: () => Promise<SyncWorkerResult>,
): Promise<SyncRunRow> {
  if (runningJobs.has(jobName)) {
    throw new SyncAlreadyRunningError(jobName);
  }

  runningJobs.add(jobName);
  const startedAt = Date.now();

  const [inserted] = db
    .insert(syncRuns)
    .values({
      jobName,
      status: 'running',
      fetchedCount: 0,
      savedCount: 0,
      startedAt,
    })
    .returning()
    .all();

  if (!inserted) {
    runningJobs.delete(jobName);
    throw new Error(`Failed to create sync_runs record for "${jobName}"`);
  }

  try {
    const result = await worker();
    const finishedAt = Date.now();
    const [updated] = db
      .update(syncRuns)
      .set({
        status: result.status,
        fetchedCount: result.fetchedCount,
        savedCount: result.savedCount,
        durationMs: Math.max(0, finishedAt - startedAt),
        errorMsg: truncateText(result.errorMsg, 1000),
        metaJson: result.metaJson ?? null,
        finishedAt,
      })
      .where(eq(syncRuns.id, inserted.id))
      .returning()
      .all();

    return updated ?? inserted;
  } catch (err) {
    const finishedAt = Date.now();
    const [updated] = db
      .update(syncRuns)
      .set({
        status: 'failed',
        durationMs: Math.max(0, finishedAt - startedAt),
        errorMsg: formatErrorMessage(err, 1000),
        finishedAt,
      })
      .where(eq(syncRuns.id, inserted.id))
      .returning()
      .all();

    return updated ?? inserted;
  } finally {
    runningJobs.delete(jobName);
  }
}
