import { randomBytes, timingSafeEqual } from 'node:crypto';
import { hashToken } from '../auth/tokens.js';

const PREFIX = 'dpk';

export interface GeneratedKey {
  key: string;
  prefix: string;
  keyHash: string;
}

/** dpk_<8 hex>_<secret>: the middle part finds the key, the hash of the whole key checks it. */
export function generateApiKey(): GeneratedKey {
  const prefix = randomBytes(4).toString('hex');
  const key = `${PREFIX}_${prefix}_${randomBytes(24).toString('base64url')}`;
  return { key, prefix, keyHash: hashToken(key) };
}

export function parseApiKey(key: string): { prefix: string; keyHash: string } | null {
  const match = /^dpk_([0-9a-f]{8})_[A-Za-z0-9_-]{20,}$/.exec(key);
  return match ? { prefix: match[1]!, keyHash: hashToken(key) } : null;
}

export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
