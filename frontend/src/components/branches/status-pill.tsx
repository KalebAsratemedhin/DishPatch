import { Badge } from '@dishpatch/ui/components/badge';
import type { BranchStatus } from './hours';

const VARIANTS = { open: 'success', closed: 'neutral', paused: 'warning' } as const;

/** A branch's state right now: open, closed or paused. */
export function StatusPill({ status }: { status: BranchStatus }) {
  return <Badge variant={VARIANTS[status.state]}>{status.label}</Badge>;
}
