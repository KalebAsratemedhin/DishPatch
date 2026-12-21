import type { AuthResponse } from '@dishpatch/contracts';

export const API_BASE = '/api';
export const REFRESH_PATH = '/identity/auth/refresh';

export type RefreshResult =
  | { kind: 'signed-in'; data: AuthResponse }
  | { kind: 'signed-out' }
  /** The API could not be reached (e.g. a sleeping free service): keep the current state. */
  | { kind: 'unreachable' };

let inflight: Promise<RefreshResult> | null = null;

async function attempt(): Promise<RefreshResult & { conflict?: boolean }> {
  const res = await fetch(`${API_BASE}${REFRESH_PATH}`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  if (res.ok) return { kind: 'signed-in', data: (await res.json()) as AuthResponse };
  if (res.status === 401) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    return { kind: 'signed-out', conflict: body?.error?.code === 'REFRESH_CONFLICT' };
  }
  return { kind: 'unreachable' };
}

/**
 * Exchanges the refresh cookie for a new access token. One request at a time: concurrent callers
 * share it. When another tab rotated the cookie a moment earlier, tries once more with the new one.
 */
export function refreshSession(): Promise<RefreshResult> {
  inflight ??= (async (): Promise<RefreshResult> => {
    try {
      let result = await attempt();
      if (result.conflict) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        result = await attempt();
      }
      return result.kind === 'signed-in'
        ? { kind: 'signed-in', data: result.data }
        : { kind: result.kind };
    } catch {
      return { kind: 'unreachable' };
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

const HINT_KEY = 'dishpatch.hasSession';

/**
 * A hint, not a credential: set while this browser holds a session, so public pages (the landing
 * page) restore it only when there is one, and anonymous visitors never call the API.
 */
export function rememberSessionHint(present: boolean) {
  try {
    if (present) localStorage.setItem(HINT_KEY, '1');
    else localStorage.removeItem(HINT_KEY);
  } catch {
    // Storage unavailable (private mode): public pages just show the signed-out state.
  }
}

export function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}
