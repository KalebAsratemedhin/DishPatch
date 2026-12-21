import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

const TEST_DATABASE = 'dishpatch_test_logistics';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Migrated test database, or null when no Postgres is configured (DB tests are skipped). */
    databaseUrl: string | null;
  }
}

/**
 * Creates this service's own test database on the configured Postgres server (CI: the job's
 * service; locally: docker compose) and applies the migrations.
 */
export default async function setup(project: TestProject) {
  if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
  const base = process.env.DATABASE_URL;
  if (!base) {
    project.provide('databaseUrl', null);
    return;
  }

  const admin = new URL(base);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
    TEST_DATABASE,
  ]);
  if (exists.rowCount === 0) await client.query(`CREATE DATABASE ${TEST_DATABASE}`);
  await client.end();

  const url = new URL(base);
  url.pathname = `/${TEST_DATABASE}`;
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url.toString(), DIRECT_URL: url.toString() },
    stdio: 'pipe',
  });
  project.provide('databaseUrl', url.toString());
}
