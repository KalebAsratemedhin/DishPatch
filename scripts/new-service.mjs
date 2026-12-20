#!/usr/bin/env node
// Creates a backend service from backend/templates/service.
//   pnpm new:service <name> --port <port>      e.g. pnpm new:service order --port 4003
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { port: { type: 'string' } },
});
const name = positionals[0];
const port = Number(values.port);

if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || !Number.isInteger(port)) {
  console.error('Usage: pnpm new:service <name> --port <port>   (name: lowercase, e.g. order)');
  process.exit(1);
}

const root = new URL('..', import.meta.url).pathname;
const template = join(root, 'backend/templates/service');
const target = join(root, 'backend/services', `${name}-service`);
if (existsSync(target)) {
  console.error(`${target} already exists`);
  process.exit(1);
}

cpSync(template, target, { recursive: true });

const walk = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

for (const file of walk(target)) {
  const content = readFileSync(file, 'utf8');
  const replaced = content.replaceAll('__NAME__', name).replaceAll('__PORT__', String(port));
  if (replaced !== content) writeFileSync(file, replaced);
}

console.log(`Created backend/services/${name}-service (port ${port}).
Next:
  1. Add "CREATE DATABASE dishpatch_${name};" to infra/postgres/init.sql (and create it locally).
  2. Add '${name}' to BACKEND_SERVICES in backend/packages/contracts/src/services.ts
     and ${name.toUpperCase().replaceAll('-', '_')}_SERVICE_URL to the gateway config.
  3. pnpm install && pnpm setup:env
  4. pnpm --filter @dishpatch/${name}-service db:migrate:dev --name init`);
