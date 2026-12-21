import type { Metadata } from 'next';
import { DispatchBoard } from '@/components/ops/dispatch/dispatch-board';

export const metadata: Metadata = { title: 'Dispatch' };

export default function Page() {
  return <DispatchBoard />;
}
