/** DEVELOPMENT ONLY: drops all data, re-applies migrations and loads demo data. */
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { Client } from 'pg';

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to reset a production database');
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
  await c.end();
  const root = path.join(__dirname, '../..');
  execFileSync('npx', ['tsx', 'src/db/migrate.ts'], { cwd: root, stdio: 'inherit' });
  execFileSync('npx', ['tsx', 'src/db/seed.ts', '--demo'], { cwd: root, stdio: 'inherit' });
}
main().catch((e) => { console.error(e); process.exit(1); });
