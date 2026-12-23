import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { resolveDatabasePath } from '../config.ts';
import * as schema from './schema.ts';

export function createDatabaseConnection(customPath?: string) {
  const targetPath = resolveDatabasePath(customPath);
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const sqlite = new Database(targetPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('foreign_keys = ON');

  const db = drizzle(sqlite, { schema });
  return { sqlite, db, dbPath: targetPath };
}

export const { sqlite, db, dbPath } = createDatabaseConnection();

export function closeDatabase(): void {
  if (sqlite.open) {
    sqlite.close();
  }
}

export { schema };
