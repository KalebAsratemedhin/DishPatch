'use client';

import type { Order } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { TrackingMap } from '@/components/tracking/tracking-map';
import { useDeliveryTracking } from '@/hooks/use-delivery-tracking';
import { courierHasIt } from './courier-line';

/** The delivery on a live map while a courier has it, and the customer's link to share. */
export function OrderTracking({ order }: { order: Order }) {
  const token = order.delivery?.trackingToken;
  const waiting = order.delivery?.status === 'pending_assignment';
  if (!token || (!waiting && !courierHasIt(order))) return null;
  return (
    <div className="mb-3 grid gap-3">
      {!waiting && <LiveDelivery token={token} />}
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() =>
          navigator.clipboard.writeText(`${window.location.origin}/track/${token}`).then(
            () => toast.success('Tracking link copied'),
            () => toast.error('Couldn’t copy the link'),
          )
        }
      >
        <Link2 /> Copy the customer’s tracking link
      </Button>
    </div>
  );
}

function LiveDelivery({ token }: { token: string }) {
  const tracking = useDeliveryTracking(token);
  if (tracking.status === 'loading') return <Skeleton className="h-60 rounded-2xl" />;
  if (tracking.status === 'gone') return null;
  return (
    <div className="grid gap-1.5">
      <TrackingMap view={tracking.view} className="h-60" />
      {!tracking.view.position && (
        <p className="text-xs text-muted-foreground">
          The courier’s location isn’t available right now.
        </p>
      )}
    </div>
  );
}
