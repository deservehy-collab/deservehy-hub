import path from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';

const repoRoot = path.resolve(process.cwd(), '../..');
dotenv.config({ path: path.resolve(repoRoot, '.env') });

const rawDbUrl = (process.env.DATABASE_URL ?? './data/app.db').trim();
const resolvedDbUrl =
  rawDbUrl === ':memory:'
    ? ':memory:'
    : path.isAbsolute(rawDbUrl)
      ? rawDbUrl
      : path.resolve(repoRoot, rawDbUrl);

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: resolvedDbUrl,
  },
});
