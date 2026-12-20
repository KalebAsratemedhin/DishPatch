import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface AuthState {
  /** Short-lived JWT, kept in memory only. The refresh token lives in an httpOnly cookie. */
  accessToken: string | null;
}

const initialState: AuthState = { accessToken: null };

export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    tokenReceived(state, action: PayloadAction<string>) {
      state.accessToken = action.payload;
    },
    loggedOut(state) {
      state.accessToken = null;
    },
  },
});

export const { tokenReceived, loggedOut } = authSlice.actions;
