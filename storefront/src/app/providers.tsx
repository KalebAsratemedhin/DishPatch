'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Toaster } from '@dishpatch/ui/components/sonner';
import { Provider } from 'react-redux';
import { makeStore, type AppStore } from '@/store';
import {
  hasSessionHint,
  refreshSession,
  rememberSession,
  signedIn,
  signedOut,
} from '@/store/session';

/** Restores a signed-in customer from the refresh cookie, once per page load. */
function restoreSession(store: AppStore) {
  if (!hasSessionHint()) {
    store.dispatch(signedOut());
    return;
  }
  void refreshSession().then((session) => {
    if (session) store.dispatch(signedIn(session));
    else {
      rememberSession(false);
      store.dispatch(signedOut());
    }
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [store] = useState(makeStore);
  useEffect(() => restoreSession(store), [store]);
  return (
    <Provider store={store}>
      {children}
      {/* The storefront is always light. */}
      <Toaster theme="light" position="bottom-center" />
    </Provider>
  );
}
