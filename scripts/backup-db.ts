import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import dotenv from 'dotenv';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
dotenv.config({ path: path.resolve(REPO_ROOT, '.env') });

const rawDbUrl = (process.env.DATABASE_URL ?? './data/app.db').trim();
if (rawDbUrl === ':memory:') {
  console.error('[db:backup] Cannot back up an in-memory database.');
  process.exit(1);
}

const sourceDbPath = path.isAbsolute(rawDbUrl)
  ? rawDbUrl
  : path.resolve(REPO_ROOT, rawDbUrl);

if (!fs.existsSync(sourceDbPath)) {
  console.error(`[db:backup] Source database not found: ${sourceDbPath}`);
  process.exit(1);
}

const backupDir = path.join(path.dirname(sourceDbPath), 'backups');
fs.mkdirSync(backupDir, { recursive: true });

function formatBackupStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

const KEEP_COUNT = 7;
const targetFile = path.join(backupDir, `app-${formatBackupStamp(new Date())}.db`);

async function main() {
  const sqlite = new Database(sourceDbPath, { readonly: true });
  try {
    await sqlite.backup(targetFile);
    console.log(`[db:backup] Created backup: ${targetFile}`);
  } finally {
    sqlite.close();
  }

  // Keep only the latest 7 backup files matching app-*.db
  const backups = fs
    .readdirSync(backupDir)
    .filter((name) => /^app-\d{8}-\d{6}\.db$/.test(name))
    .sort()
    .reverse();

  for (const oldName of backups.slice(KEEP_COUNT)) {
    const oldPath = path.join(backupDir, oldName);
    fs.unlinkSync(oldPath);
    console.log(`[db:backup] Removed old backup: ${oldPath}`);
  }
}

void main().catch((err) => {
  console.error('[db:backup] Failed:', err);
  process.exit(1);
});
