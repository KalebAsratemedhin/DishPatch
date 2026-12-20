import { configureStore, type UnknownAction } from '@reduxjs/toolkit';
import { baseApi } from './api/base-api';
import { authSlice, type AuthState } from './auth-slice';

export interface RootState {
  [baseApi.reducerPath]: ReturnType<typeof baseApi.reducer>;
  [authSlice.name]: AuthState;
}

/**
 * Hand-written instead of combineReducers: combineReducers probes reducers with random action
 * types (Math.random), which Next.js Cache Components forbids while prerendering. Add new slices
 * here. Returns the previous state object when nothing changed, like combineReducers.
 */
function rootReducer(state: RootState | undefined, action: UnknownAction): RootState {
  const api = baseApi.reducer(state?.[baseApi.reducerPath], action);
  const auth = authSlice.reducer(state?.[authSlice.name], action);
  if (state && state[baseApi.reducerPath] === api && state[authSlice.name] === auth) return state;
  return { [baseApi.reducerPath]: api, [authSlice.name]: auth };
}

export function makeStore() {
  return configureStore({
    reducer: rootReducer,
    middleware: (getDefault) => getDefault().concat(baseApi.middleware),
  });
}

export type AppStore = ReturnType<typeof makeStore>;
export type AppDispatch = AppStore['dispatch'];
