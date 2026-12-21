import { connection } from 'next/server';

/**
 * Settings the browser needs that differ per environment, read when requested (not baked into the
 * build), so one image works anywhere.
 */
export async function GET() {
  await connection();
  return Response.json({
    storefrontUrl: (process.env.STOREFRONT_URL ?? 'http://localhost:3001').replace(/\/$/, ''),
  });
}
