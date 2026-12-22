'use client';

import type { AlertKind, AppNotification } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@dishpatch/ui/components/dropdown-menu';
import { cn } from '@dishpatch/ui/lib/utils';
import {
  Bell,
  Bike,
  CreditCard,
  MailWarning,
  PackageX,
  TimerOff,
  type LucideIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DeliverySheet } from '@/components/ops/dispatch/delivery-sheet';
import { OrderDrawer } from '@/components/orders/order-drawer';
import { ago } from '@/lib/orders';
import {
  useMarkNotificationsReadMutation,
  useNotificationFeedQuery,
  type Feed,
} from '@/store/api/notifications-api';

const ICONS: Record<AlertKind, LucideIcon> = {
  order_missed: TimerOff,
  no_courier: Bike,
  delivery_failed: PackageX,
  email_undelivered: MailWarning,
  payment_failed: CreditCard,
};

/** What needs attention, for a restaurant or for ops. Opening one shows its order or delivery. */
export function NotificationBell({ feed }: { feed: Feed }) {
  const { data } = useNotificationFeedQuery(feed, { pollingInterval: 30_000 });
  const [markRead] = useMarkNotificationsReadMutation();
  const [open, setOpen] = useState<AppNotification | null>(null);
  const router = useRouter();
  const unread = data?.unread ?? 0;
  const list = data?.notifications ?? [];

  function show(n: AppNotification) {
    if (n.kind === 'payment_failed') {
      router.push(feed === 'ops' ? '/ops/restaurants' : '/dashboard/billing');
    } else {
      setOpen(n);
    }
  }

  return (
    <>
      <DropdownMenu onOpenChange={(shown) => shown && unread > 0 && void markRead(feed)}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="relative shrink-0"
              aria-label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'}
            />
          }
        >
          <Bell />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.65rem] font-semibold text-primary-foreground tabular-nums"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Notifications</DropdownMenuLabel>
            {list.length === 0 && (
              <p className="px-2.5 py-4 text-sm text-muted-foreground">
                Nothing yet. Problems that need you show up here.
              </p>
            )}
            {list.map((n) => {
              const Icon = ICONS[n.kind];
              return (
                <DropdownMenuItem key={n.id} className="items-start" onClick={() => show(n)}>
                  <Icon
                    className={cn('mt-0.5', n.read ? 'text-muted-foreground' : 'text-primary')}
                  />
                  <span className="grid min-w-0 gap-0.5">
                    <span className={cn(!n.read && 'font-semibold')}>{n.title}</span>
                    <span className="text-xs text-muted-foreground">{n.body}</span>
                    <span className="text-xs text-muted-foreground">{ago(n.createdAt)}</span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {feed === 'ops' ? (
        open?.deliveryId && <DeliverySheet id={open.deliveryId} onClose={() => setOpen(null)} />
      ) : (
        <OrderDrawer orderId={open?.orderId ?? null} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
