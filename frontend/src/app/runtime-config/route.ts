import { connection } from 'next/server';

/**
 * Runtime settings for the browser, read from the server's environment on each request.
 * This keeps them out of the build, so the same Docker image works in every environment.
 */
export async function GET() {
  await connection();
  return Response.json(
    { apiUrl: process.env.API_URL ?? 'http://localhost:4000' },
    { headers: { 'cache-control': 'no-store' } },
  );
}
