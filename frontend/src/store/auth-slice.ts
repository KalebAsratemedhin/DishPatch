import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { AuthResponse, UserProfile } from '@dishpatch/contracts';

/**
 * idle: not checked yet (nothing has asked); loading: restoring from the refresh cookie;
 * error: the API could not be reached, so we don't know.
 */
export type SessionStatus = 'idle' | 'loading' | 'authenticated' | 'anonymous' | 'error';

export interface AuthState {
  /** Short-lived JWT, kept in memory only. The refresh token lives in an httpOnly cookie. */
  accessToken: string | null;
  user: UserProfile | null;
  status: SessionStatus;
  /** The organization the user is working in (sent as x-organization-id). */
  organizationId: string | null;
}

const initialState: AuthState = {
  accessToken: null,
  user: null,
  status: 'idle',
  organizationId: null,
};

export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    sessionLoading(state) {
      state.status = 'loading';
    },
    signedIn(state, action: PayloadAction<AuthResponse>) {
      state.accessToken = action.payload.accessToken;
      state.user = action.payload.user;
      state.status = 'authenticated';
    },
    signedOut(state) {
      state.accessToken = null;
      state.user = null;
      state.status = 'anonymous';
      state.organizationId = null;
    },
    sessionUnavailable(state) {
      state.status = 'error';
    },
    userUpdated(state, action: PayloadAction<UserProfile>) {
      state.user = action.payload;
    },
    organizationSelected(state, action: PayloadAction<string | null>) {
      state.organizationId = action.payload;
    },
  },
});

export const {
  sessionLoading,
  signedIn,
  signedOut,
  sessionUnavailable,
  userUpdated,
  organizationSelected,
} = authSlice.actions;
