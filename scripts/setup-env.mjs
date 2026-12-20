#!/usr/bin/env node
// Copies each app's .env.example to .env (local development). Existing .env files are kept.
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const apps = [
  'frontend',
  ...readdirSync(join(root, 'backend/services')).map((dir) => join('backend/services', dir)),
];

for (const app of apps) {
  const example = join(root, app, '.env.example');
  const env = join(root, app, '.env');
  if (!existsSync(example)) continue;
  if (existsSync(env)) {
    console.log(`kept     ${app}/.env`);
  } else {
    copyFileSync(example, env);
    console.log(`created  ${app}/.env`);
  }
}
