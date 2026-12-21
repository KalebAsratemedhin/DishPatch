import type { CustomerAuthResponse, CustomerProfile } from '@dishpatch/contracts';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type SessionStatus = 'unknown' | 'guest' | 'signed-in';

export interface SessionState {
  status: SessionStatus;
  accessToken: string | null;
  customer: CustomerProfile | null;
  /** Signed out on purpose in this tab (sign out, account closed), not expired. */
  byUser: boolean;
}

const initialState: SessionState = {
  status: 'unknown',
  accessToken: null,
  customer: null,
  byUser: false,
};

/** The signed-in customer, if any. The access token lives only in memory. */
export const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    signedIn: (_state, { payload }: PayloadAction<CustomerAuthResponse>): SessionState => ({
      status: 'signed-in',
      accessToken: payload.accessToken,
      customer: payload.customer,
      byUser: false,
    }),
    profileUpdated: (state, { payload }: PayloadAction<CustomerProfile>) => {
      state.customer = payload;
    },
    signedOut: (_state, action: PayloadAction<{ byUser?: boolean } | undefined>): SessionState => ({
      status: 'guest',
      accessToken: null,
      customer: null,
      byUser: action.payload?.byUser ?? false,
    }),
  },
});

export const { signedIn, profileUpdated, signedOut } = sessionSlice.actions;

/**
 * Whether this browser has had a session: only then is a refresh worth trying on load (it saves
 * a request, and a 401, for every guest).
 */
const HINT = 'dishpatch.customer.session';
export const hasSessionHint = () => {
  try {
    return localStorage.getItem(HINT) === '1';
  } catch {
    return false;
  }
};
export const rememberSession = (on: boolean) => {
  try {
    if (on) localStorage.setItem(HINT, '1');
    else localStorage.removeItem(HINT);
  } catch {
    // Private mode: sign-in still works for this tab.
  }
};

let refreshing: Promise<CustomerAuthResponse | null> | null = null;

/** Swaps the refresh cookie for a new access token. Shared by concurrent callers. */
export function refreshSession(): Promise<CustomerAuthResponse | null> {
  refreshing ??= fetch('/api/identity/customer/auth/refresh', {
    method: 'POST',
    credentials: 'same-origin',
  })
    .then((res) => (res.ok ? (res.json() as Promise<CustomerAuthResponse>) : null))
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}
