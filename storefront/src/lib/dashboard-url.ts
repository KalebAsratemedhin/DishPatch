import { connection } from 'next/server';

/** The dashboard app's address, read when the page is served (not at build), so one image works anywhere. */
export async function dashboardUrl() {
  await connection();
  return (process.env.DASHBOARD_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}
