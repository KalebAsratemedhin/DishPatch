import { createHmac, timingSafeEqual } from 'node:crypto';
import { actorSchema, type Actor } from '@dishpatch/contracts';

export interface SignedActor {
  header: string;
  signature: string;
}

function sign(value: string, secret: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

/** Encodes an actor for the actor header and signs it (the gateway does this). */
export function signActor(actor: Actor, secret: string): SignedActor {
  const header = Buffer.from(JSON.stringify(actor)).toString('base64url');
  return { header, signature: sign(header, secret) };
}

/** Checks the signature and shape of an actor header. Returns null when either is wrong. */
export function verifyActor(header: string, signature: string, secret: string): Actor | null {
  const expected = Buffer.from(sign(header, secret));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  try {
    const parsed = actorSchema.safeParse(JSON.parse(Buffer.from(header, 'base64url').toString()));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
