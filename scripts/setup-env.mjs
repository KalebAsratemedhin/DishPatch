#!/usr/bin/env node
// Copies each app's .env.example to .env (local development). Existing .env files are kept, and
// variables added to .env.example since they were created are appended to them.
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const apps = [
  'frontend',
  'storefront',
  ...readdirSync(join(root, 'backend/services')).map((dir) => join('backend/services', dir)),
];

const keysOf = (text) =>
  new Set(
    text
      .split('\n')
      .map((line) => /^([A-Z0-9_]+)=/.exec(line)?.[1])
      .filter(Boolean),
  );

for (const app of apps) {
  const example = join(root, app, '.env.example');
  const env = join(root, app, '.env');
  if (!existsSync(example)) continue;
  if (!existsSync(env)) {
    copyFileSync(example, env);
    console.log(`created  ${app}/.env`);
    continue;
  }

  const present = keysOf(readFileSync(env, 'utf8'));
  const missing = readFileSync(example, 'utf8')
    .split('\n')
    .filter((line) => {
      const key = /^([A-Z0-9_]+)=/.exec(line)?.[1];
      return key && !present.has(key);
    });
  if (missing.length === 0) {
    console.log(`kept     ${app}/.env`);
  } else {
    appendFileSync(env, `\n# Added by setup:env\n${missing.join('\n')}\n`);
    console.log(`updated  ${app}/.env (${missing.map((line) => line.split('=')[0]).join(', ')})`);
  }
}
