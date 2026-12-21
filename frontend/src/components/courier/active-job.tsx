'use client';

import { FAILURE_REASONS, type CourierJob, type FailureReason } from '@dishpatch/contracts';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Field } from '@dishpatch/ui/components/field';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import {
  Camera,
  Check,
  Loader2,
  MapPin,
  Navigation,
  Package,
  Phone,
  Store,
  Undo2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  useCompleteDeliveryMutation,
  useFailDeliveryMutation,
  useJobStepMutation,
  useReleaseDeliveryMutation,
  useSignProofUploadMutation,
} from '@/store/api/logistics-api';
import { directionsUrl, oneLine } from './directions';

const STEPS = [
  { status: 'assigned', label: 'To restaurant' },
  { status: 'courier_at_pickup', label: 'At restaurant' },
  { status: 'picked_up', label: 'On the way' },
  { status: 'courier_at_dropoff', label: 'At drop-off' },
] as const;

const FAILURE_LABELS: Record<FailureReason, string> = {
  customer_unreachable: 'Can’t reach the customer',
  address_not_found: 'Can’t find the address',
  refused: 'Customer refused it',
  unsafe: 'Not safe to deliver',
  other: 'Something else',
};

const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : null;

/** The delivery the courier is on: where to go, and the next tap. */
export function ActiveJob({ job }: { job: CourierJob }) {
  const [step, stepping] = useJobStepMutation();
  const [sign] = useSignProofUploadMutation();
  const [complete, completing] = useCompleteDeliveryMutation();
  const [release, releasing] = useReleaseDeliveryMutation();
  const [uploading, setUploading] = useState(false);
  const [failing, setFailing] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const at = STEPS.findIndex((s) => s.status === job.status);
  const collected = job.status === 'picked_up' || job.status === 'courier_at_dropoff';
  const busy = stepping.isLoading || completing.isLoading || uploading;

  const go = (s: 'arrived-pickup' | 'picked-up' | 'arrived-dropoff') =>
    void step({ id: job.id, step: s })
      .unwrap()
      .catch((e: unknown) => toast.error(errorMessage(e)));

  async function finishWithPhoto(file: File) {
    setUploading(true);
    try {
      const signature = await sign(job.id).unwrap();
      const form = new FormData();
      form.append('file', file);
      form.append('api_key', signature.apiKey);
      form.append('timestamp', String(signature.timestamp));
      form.append('signature', signature.signature);
      form.append('folder', signature.folder);
      form.append('type', signature.type);
      const res = await fetch(signature.uploadUrl, { method: 'POST', body: form });
      if (!res.ok) throw new Error('The photo didn’t upload. Try again.');
      const uploaded = (await res.json()) as {
        public_id: string;
        format?: string;
        resource_type: string;
      };
      await complete({
        id: job.id,
        proof: {
          publicId: uploaded.public_id,
          format: uploaded.format ?? 'jpg',
          resourceType: uploaded.resource_type === 'raw' ? 'raw' : 'image',
        },
      }).unwrap();
      toast.success('Delivered. Nice work!');
    } catch (error) {
      toast.error(
        error instanceof Error && !('status' in error) ? error.message : errorMessage(error),
      );
    } finally {
      setUploading(false);
      if (camera.current) camera.current.value = '';
    }
  }

  function primary() {
    switch (job.status) {
      case 'assigned':
        return { label: 'I’m at the restaurant', icon: Store, run: () => go('arrived-pickup') };
      case 'courier_at_pickup':
        return { label: 'I’ve got the order', icon: Package, run: () => go('picked-up') };
      case 'picked_up':
        return { label: 'I’m at the drop-off', icon: MapPin, run: () => go('arrived-dropoff') };
      default:
        return job.proofRequired
          ? null
          : {
              label: 'Delivered',
              icon: Check,
              run: () =>
                void complete({ id: job.id })
                  .unwrap()
                  .then(() => toast.success('Delivered. Nice work!'))
                  .catch((e: unknown) => toast.error(errorMessage(e))),
            };
    }
  }
  const action = primary();
  const target = collected ? job.dropoff : job.pickup;

  return (
    <section className="grid gap-4 rounded-3xl border-2 border-primary/40 bg-card p-5 sm:p-6">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Order #{job.orderNumber}</p>
          <h2 className="truncate font-heading text-2xl font-semibold">{job.restaurantName}</h2>
        </div>
        <span className="shrink-0 rounded-xl bg-primary/10 px-2.5 py-1 text-sm font-medium text-primary">
          {job.itemCount} {job.itemCount === 1 ? 'item' : 'items'}
        </span>
      </header>

      <ol className="grid grid-cols-4 gap-1" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s.status} className="grid gap-1.5">
            <span className={cn('h-1.5 rounded-full', i <= at ? 'bg-primary' : 'bg-muted')} />
            <span
              className={cn(
                'text-[0.7rem] leading-tight',
                i === at ? 'font-semibold text-foreground' : 'text-muted-foreground',
              )}
            >
              {s.label}
            </span>
          </li>
        ))}
      </ol>

      <Place
        kind={collected ? 'Drop-off' : 'Pickup'}
        place={target}
        when={
          collected
            ? job.dropoffEtaAt && `Expected by ${clock(job.dropoffEtaAt)}`
            : `Food ready ${clock(job.readyAt)}`
        }
      />
      {!collected && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MapPin className="size-4" /> Then to {job.dropoff.address.city}
          {job.dropoff.address.postalCode
            ? `, ${job.dropoff.address.postalCode.split(' ')[0]}`
            : ''}
        </p>
      )}

      {action ? (
        <Button size="lg" className="h-14 text-base" disabled={busy} onClick={action.run}>
          {busy ? <Loader2 className="animate-spin" /> : <action.icon />}
          {action.label}
        </Button>
      ) : (
        // A label opens the camera directly (no script needed to click the hidden input).
        <label
          htmlFor={`proof-${job.id}`}
          aria-disabled={busy}
          className={cn(
            buttonVariants({ size: 'lg' }),
            'h-14 cursor-pointer text-base',
            busy && 'pointer-events-none opacity-50',
          )}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Camera />}
          {uploading ? 'Uploading photo…' : 'Photo and finish'}
        </label>
      )}
      <input
        id={`proof-${job.id}`}
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        aria-label="Photo of the delivered order"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void finishWithPhoto(file);
        }}
      />

      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        {collected ? (
          <button
            type="button"
            onClick={() => setFailing(true)}
            className="inline-flex items-center gap-1.5 py-1 text-sm text-muted-foreground hover:text-destructive"
          >
            <X className="size-4" /> Couldn’t deliver
          </button>
        ) : (
          <button
            type="button"
            disabled={releasing.isLoading}
            onClick={() => {
              if (window.confirm('Hand this job back? It goes to another courier.')) {
                void release({ id: job.id })
                  .unwrap()
                  .then(() => toast('Job handed back'))
                  .catch((e: unknown) => toast.error(errorMessage(e)));
              }
            }}
            className="inline-flex items-center gap-1.5 py-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <Undo2 className="size-4" /> Can’t do this job
          </button>
        )}
      </div>
      {failing && <FailDialog jobId={job.id} onClose={() => setFailing(false)} />}
    </section>
  );
}

function Place({
  kind,
  place,
  when,
}: {
  kind: string;
  place: CourierJob['pickup'];
  when?: string | null;
}) {
  return (
    <div className="grid gap-3 rounded-2xl bg-muted/50 p-4">
      <div>
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {kind} {when && <span className="font-normal normal-case">· {when}</span>}
        </p>
        <p className="mt-1 font-semibold">{place.name}</p>
        <p className="text-sm">{oneLine(place)}</p>
        {place.instructions && (
          <p className="mt-2 rounded-xl bg-warning/12 px-3 py-2 text-sm">“{place.instructions}”</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <a
          href={directionsUrl(place)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: 'outline' })}
        >
          <Navigation /> Directions
        </a>
        {place.phone ? (
          <a href={`tel:${place.phone}`} className={buttonVariants({ variant: 'outline' })}>
            <Phone /> Call
          </a>
        ) : (
          <span
            className={cn(buttonVariants({ variant: 'outline' }), 'pointer-events-none opacity-50')}
          >
            <Phone /> No phone
          </span>
        )}
      </div>
    </div>
  );
}

function FailDialog({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const [fail, failing] = useFailDeliveryMutation();
  const [reason, setReason] = useState<FailureReason | null>(null);
  const [note, setNote] = useState('');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>What happened?</DialogTitle>
          <DialogDescription>
            Try calling the customer first. The restaurant and Dishpatch are told straight away.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2" role="radiogroup" aria-label="Reason">
          {FAILURE_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={reason === r}
              onClick={() => setReason(r)}
              className={cn(
                'rounded-xl border px-4 py-3 text-left text-sm transition-colors hover:border-input-hover',
                reason === r && 'border-primary bg-primary/8 font-medium',
              )}
            >
              {FAILURE_LABELS[r]}
            </button>
          ))}
        </div>
        <Field id="fail-note" label="Details" optional>
          <Textarea
            id="fail-note"
            rows={2}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Back
          </Button>
          <Button
            variant="destructive"
            disabled={!reason || failing.isLoading}
            onClick={() =>
              void fail({ id: jobId, reason: reason!, note: note.trim() || null })
                .unwrap()
                .then(() => {
                  toast('Delivery marked as failed');
                  onClose();
                })
                .catch((e: unknown) => toast.error(errorMessage(e)))
            }
          >
            Couldn’t deliver
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
