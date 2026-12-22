'use client';

import type { CustomerMessage, MessageKind, MessageStatus } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { RotateCw } from 'lucide-react';
import { toast } from 'sonner';
import { ago } from '@/lib/orders';
import { useResendMessageMutation } from '@/store/api/notifications-api';

export const MESSAGE_LABELS: Record<MessageKind, string> = {
  order_accepted: 'Order accepted',
  order_ready: 'Ready to collect',
  on_the_way: 'On the way',
  delivered: 'Delivered',
  order_problem: 'Problem with the order',
};

const STATUS: Record<
  MessageStatus,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'destructive' }
> = {
  queued: { label: 'Queued', tone: 'warning' },
  sending: { label: 'Sending', tone: 'warning' },
  sent: { label: 'Sent', tone: 'neutral' },
  delivered: { label: 'Arrived', tone: 'success' },
  bounced: { label: 'Bounced', tone: 'destructive' },
  failed: { label: 'Not sent', tone: 'destructive' },
};

/** Emails sent to customers, newest first, with a retry for the ones that didn't arrive. */
export function MessageList({
  messages,
  showOrder,
}: {
  messages: CustomerMessage[];
  /** Say which order and address each one was for. */
  showOrder?: boolean;
}) {
  const [resend, resending] = useResendMessageMutation();
  return (
    <ul className="divide-y rounded-2xl border bg-card text-sm">
      {messages.map((m) => {
        const status = STATUS[m.status];
        const undelivered = m.status === 'bounced' || m.status === 'failed';
        return (
          <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {showOrder && `#${m.orderNumber} · `}
                {MESSAGE_LABELS[m.kind]}
              </p>
              <p className="text-xs break-words text-muted-foreground">
                {showOrder && `${m.to} · `}
                {ago(m.sentAt ?? m.createdAt)}
                {m.error && ` · ${m.error}`}
              </p>
            </div>
            <Badge variant={status.tone}>{status.label}</Badge>
            {undelivered && (
              <Button
                size="sm"
                variant="outline"
                disabled={resending.isLoading}
                onClick={() =>
                  resend(m.id)
                    .unwrap()
                    .then(() => toast.success('Sending it again'))
                    .catch((e: unknown) => toast.error(errorMessage(e)))
                }
              >
                <RotateCw /> Resend
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
