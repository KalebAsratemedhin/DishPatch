'use client';

import { ThemeProvider } from 'next-themes';
import { useState, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { Toaster } from '@dishpatch/ui/components/sonner';
import { makeStore } from '@/store';

export function Providers({ children }: { children: ReactNode }) {
  // One store per browser session (and per request during server rendering).
  const [store] = useState(makeStore);

  return (
    <Provider store={store}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
        {children}
        <Toaster richColors />
      </ThemeProvider>
    </Provider>
  );
}
