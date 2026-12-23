import { closeDatabase } from '../db/index.ts';
import { runMigrations } from '../db/migrate.ts';
import { runSeed } from '../db/seed.ts';
import { syncNews } from './news/index.ts';

try {
  runMigrations();
  runSeed();
  const run = await syncNews();
  console.log('[sync:news] Summary:', JSON.stringify(run));
  if (run.status === 'failed') {
    process.exitCode = 1;
  }
} finally {
  closeDatabase();
}
