import { serve } from '@hono/node-server';
import { app } from './app.ts';
import { config } from './config.ts';
import { startCronJobs } from './cron.ts';
import { closeDatabase } from './db/index.ts';
import { runMigrations } from './db/migrate.ts';
import { runSeed } from './db/seed.ts';

runMigrations();
runSeed();

const cronHandle = startCronJobs();

const server = serve(
  {
    fetch: app.fetch,
    port: config.port,
  },
  (info) => {
    console.log(`[server] Listening on http://localhost:${info.port}`);
  },
);

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] Received ${signal}, shutting down...`);
  cronHandle.stop();
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
  setTimeout(() => {
    closeDatabase();
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
