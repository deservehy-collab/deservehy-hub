import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { MIGRATIONS_DIR } from '../config.ts';
import { closeDatabase, db, dbPath } from './index.ts';

export function runMigrations(): void {
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === import.meta.filename;

if (isMain) {
  try {
    runMigrations();
    console.log(`[db:migrate] Migrations applied to ${dbPath}`);
  } finally {
    closeDatabase();
  }
}
