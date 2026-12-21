import { configureStore, type UnknownAction } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query/react';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import { storefrontApi } from './api';
import { sessionSlice, type SessionState } from './session';

export interface RootState {
  [storefrontApi.reducerPath]: ReturnType<typeof storefrontApi.reducer>;
  session: SessionState;
}

/**
 * Hand-written instead of combineReducers, which probes reducers with random action types
 * (Math.random) during prerendering.
 */
function rootReducer(state: RootState | undefined, action: UnknownAction): RootState {
  const api = storefrontApi.reducer(state?.[storefrontApi.reducerPath], action);
  const session = sessionSlice.reducer(state?.session, action);
  if (state && state[storefrontApi.reducerPath] === api && state.session === session) return state;
  return { [storefrontApi.reducerPath]: api, session };
}

export function makeStore() {
  const store = configureStore({
    reducer: rootReducer,
    middleware: (getDefault) => getDefault().concat(storefrontApi.middleware),
  });
  // Refetch when the customer comes back to the tab (sold-out dishes, order status).
  setupListeners(store.dispatch);
  return store;
}

export type AppStore = ReturnType<typeof makeStore>;
export type AppDispatch = AppStore['dispatch'];
export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
export const useSession = () => useAppSelector((state) => state.session);

export * from './api';
