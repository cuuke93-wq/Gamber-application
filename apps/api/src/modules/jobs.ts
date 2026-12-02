/**
 * Background jobs. Each job is idempotent, so running several API replicas is safe
 * (a Postgres advisory lock additionally ensures one runner at a time).
 */
import { Logger } from '@nestjs/common';
import { pool } from '../db/db';

const log = new Logger('Jobs');
type Job = { name: string; everyMs: number; run: () => Promise<unknown> };
const jobs: Job[] = [];

export function registerJob(job: Job) { jobs.push(job); }

export async function runJob(name: string) {
  const job = jobs.find((j) => j.name === name);
  if (!job) throw new Error(`Unknown job ${name}`);
  return job.run();
}
export function jobNames() { return jobs.map((j) => j.name); }

export function startScheduler() {
  for (const job of jobs) {
    setInterval(async () => {
      const lockKey = [...job.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
      const client = await pool.connect();
      try {
        const got = await client.query('select pg_try_advisory_lock($1) as ok', [lockKey]);
        if (!got.rows[0].ok) return;
        try { await job.run(); } finally { await client.query('select pg_advisory_unlock($1)', [lockKey]); }
      } catch (e: any) {
        log.error(`${job.name}: ${e.message}`);
      } finally {
        client.release();
      }
    }, job.everyMs).unref();
  }
  log.log(`Scheduler started: ${jobs.map((j) => j.name).join(', ')}`);
}
