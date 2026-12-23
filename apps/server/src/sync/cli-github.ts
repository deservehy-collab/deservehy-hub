import { closeDatabase } from '../db/index.ts';
import { runMigrations } from '../db/migrate.ts';
import { runSeed } from '../db/seed.ts';
import { syncGithubTrends } from './github/index.ts';

try {
  runMigrations();
  runSeed();
  const run = await syncGithubTrends();
  console.log('[sync:github] Summary:', JSON.stringify(run));
  if (run.status === 'failed') {
    process.exitCode = 1;
  }
} finally {
  closeDatabase();
}
