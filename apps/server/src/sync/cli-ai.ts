import { runAiEnrich } from '../ai/enrich.ts';
import { closeDatabase } from '../db/index.ts';
import { runMigrations } from '../db/migrate.ts';
import { runSeed } from '../db/seed.ts';

try {
  runMigrations();
  runSeed();
  const run = await runAiEnrich();
  console.log('[sync:ai] Summary:', JSON.stringify(run));
  if (run.status === 'failed') {
    process.exitCode = 1;
  }
} finally {
  closeDatabase();
}
