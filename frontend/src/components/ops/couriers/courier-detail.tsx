'use client';

import {
  requiredDocuments,
  type CourierDetail as Detail,
  type CourierDocument,
  type CourierStatus,
} from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Field, FormError } from '@dishpatch/ui/components/field';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorDetails, errorCode, errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  Eye,
  FileWarning,
  Mail,
  Phone,
  RotateCcw,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  AVAILABILITY_LABELS,
  DOCUMENT_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  VEHICLE_LABELS,
} from '@/lib/workforce';
import {
  useGetCourierQuery,
  useOpsDocumentLinkMutation,
  useReviewDocumentMutation,
  useSetCourierNotesMutation,
  useTransitionCourierMutation,
} from '@/store/api/logistics-api';

/** The next step forward from each pipeline status, as a button. */
const FORWARD: Partial<Record<CourierStatus, { to: CourierStatus; label: string }>> = {
  applied: { to: 'screening', label: 'Start screening' },
  screening: { to: 'documents_verified', label: 'Mark documents verified' },
  documents_verified: { to: 'trained', label: 'Mark training done' },
  trained: { to: 'active', label: 'Activate courier' },
  suspended: { to: 'active', label: 'Reinstate' },
  rejected: { to: 'screening', label: 'Reconsider' },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function CourierDetailPage({ id }: { id: string }) {
  const courier = useGetCourierQuery(id, { refetchOnFocus: true });
  if (courier.isLoading) return <FullPageSpinner />;
  if (!courier.data) {
    return (
      <FullPageMessage
        title="Couldn’t load this courier"
        description={errorMessage(courier.error)}
      />
    );
  }
  const c = courier.data;
  return (
    <div className="grid gap-8">
      <Link
        href="/ops/couriers"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Couriers
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-semibold">{c.name}</h1>
            <Badge variant={STATUS_TONES[c.status]}>{STATUS_LABELS[c.status]}</Badge>
            {c.status === 'active' && (
              <Badge variant="outline">{AVAILABILITY_LABELS[c.availability]}</Badge>
            )}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <a
              href={`mailto:${c.email}`}
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <Mail className="size-4" /> {c.email}
            </a>
            <a
              href={`tel:${c.phone}`}
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <Phone className="size-4" /> {c.phone}
            </a>
          </p>
        </div>
        <Actions courier={c} />
      </header>

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="grid content-start gap-8">
          <section className="grid gap-3">
            <h2 className="text-lg font-semibold">Documents</h2>
            <ul className="grid gap-2">
              {requiredDocuments(c.vehicle).map((kind) => (
                <li key={kind}>
                  <DocumentReview
                    courierId={c.id}
                    kind={kind}
                    doc={c.documents.find((d) => d.kind === kind) ?? null}
                  />
                </li>
              ))}
            </ul>
          </section>
          {c.about && (
            <section className="grid gap-2">
              <h2 className="text-lg font-semibold">About them</h2>
              <p className="rounded-2xl bg-muted/50 p-4 whitespace-pre-line">{c.about}</p>
            </section>
          )}
          <Notes courier={c} />
        </div>

        <aside className="grid content-start gap-6">
          <dl className="grid gap-3 rounded-2xl border bg-card p-5 text-sm">
            {[
              ['Zone', c.zone.name],
              [
                'Vehicle',
                `${VEHICLE_LABELS[c.vehicle]}${c.vehiclePlate ? ` · ${c.vehiclePlate}` : ''}`,
              ],
              ['Applied', when(c.appliedAt)],
              ['Active since', c.activatedAt ? when(c.activatedAt) : '–'],
              ['Rating', c.rating ? `${c.rating.average.toFixed(1)} (${c.rating.count})` : '–'],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <section className="grid gap-3">
            <h2 className="text-sm font-semibold text-muted-foreground">History</h2>
            <ol className="grid gap-3 border-l pl-4">
              {[...c.history].reverse().map((h, i) => (
                <li key={i} className="relative text-sm">
                  <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-primary" />
                  <p className="font-medium">{STATUS_LABELS[h.to]}</p>
                  <p className="text-xs text-muted-foreground">
                    {when(h.at)}
                    {h.by && ` · ${h.by}`}
                  </p>
                  {h.note && <p className="mt-0.5 text-muted-foreground">“{h.note}”</p>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Actions({ courier: c }: { courier: Detail }) {
  const [move, moving] = useTransitionCourierMutation();
  const [asking, setAsking] = useState<null | 'rejected' | 'suspended' | 'override'>(null);
  const forward = FORWARD[c.status];

  async function go(to: CourierStatus, extra: { note?: string; overrideDocuments?: boolean } = {}) {
    try {
      await move({ id: c.id, to, ...extra }).unwrap();
      toast.success(`${c.name}: ${STATUS_LABELS[to]}`);
      setAsking(null);
      return true;
    } catch (error) {
      if (errorCode(error) === 'DOCUMENTS_MISSING') {
        setAsking('override');
        return false;
      }
      toast.error(errorMessage(error));
      return false;
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {['applied', 'screening', 'documents_verified', 'trained'].includes(c.status) && (
        <Button variant="outline" onClick={() => setAsking('rejected')}>
          <X /> Reject
        </Button>
      )}
      {c.status === 'active' && (
        <Button
          variant="outline"
          className="text-destructive hover:text-destructive"
          onClick={() => setAsking('suspended')}
        >
          <Ban /> Suspend
        </Button>
      )}
      {forward && (
        <Button disabled={moving.isLoading} onClick={() => void go(forward.to)}>
          {c.status === 'suspended' || c.status === 'rejected' ? <RotateCcw /> : <ArrowRight />}
          {forward.label}
        </Button>
      )}
      {(asking === 'rejected' || asking === 'suspended') && (
        <NoteDialog
          title={asking === 'rejected' ? `Reject ${c.name}?` : `Suspend ${c.name}?`}
          description={
            asking === 'rejected'
              ? 'They’ll see your note and can apply again later.'
              : 'They go offline now, come off every upcoming shift, and see your note.'
          }
          confirm={asking === 'rejected' ? 'Reject' : 'Suspend'}
          pending={moving.isLoading}
          onClose={() => setAsking(null)}
          onConfirm={(note) => go(asking, { note })}
        />
      )}
      {asking === 'override' && (
        <NoteDialog
          title="Some documents aren’t approved"
          description={`Missing: ${c.missingDocuments.map((k) => DOCUMENT_LABELS[k]).join(', ')}. Verify anyway if you checked them in person; the note goes in the history.`}
          confirm="Verify anyway"
          optional
          pending={moving.isLoading}
          onClose={() => setAsking(null)}
          onConfirm={(note) => go('documents_verified', { note, overrideDocuments: true })}
        />
      )}
    </div>
  );
}

function NoteDialog({
  title,
  description,
  confirm,
  optional,
  pending,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirm: string;
  optional?: boolean;
  pending: boolean;
  onClose: () => void;
  onConfirm: (note: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!optional && !note.trim()) {
      setError('Add a note: the courier sees it');
      return;
    }
    await onConfirm(note.trim());
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form id="note-dialog" onSubmit={onSubmit} noValidate className="grid gap-3">
          <FormError message={error} />
          <Field id="transition-note" label="Note" optional={optional}>
            <Textarea
              id="transition-note"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="note-dialog" disabled={pending}>
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DocumentReview({
  kind,
  doc,
}: {
  courierId: string;
  kind: CourierDocument['kind'];
  doc: CourierDocument | null;
}) {
  const [review, reviewing] = useReviewDocumentMutation();
  const [link] = useOpsDocumentLinkMutation();
  const [rejecting, setRejecting] = useState(false);

  async function view() {
    try {
      const { url } = await link(doc!.id).unwrap();
      window.open(url, '_blank', 'noopener');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }
  async function decide(status: 'approved' | 'rejected', note?: string) {
    try {
      await review({ documentId: doc!.id, status, note }).unwrap();
      setRejecting(false);
      return true;
    } catch (error) {
      toast.error(
        errorDetails<{ properties?: { note?: { errors: string[] } } }>(error)?.properties?.note
          ?.errors[0] ?? errorMessage(error),
      );
      return false;
    }
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4',
        doc?.status === 'pending' && 'border-warning/50 bg-warning/5',
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {DOCUMENT_LABELS[kind]}
          {!doc ? (
            <Badge size="sm">Not uploaded</Badge>
          ) : (
            <Badge
              size="sm"
              variant={
                ({ pending: 'warning', approved: 'success', rejected: 'destructive' } as const)[
                  doc.status
                ]
              }
            >
              {{ pending: 'To review', approved: 'Approved', rejected: 'Rejected' }[doc.status]}
            </Badge>
          )}
        </p>
        {doc && (
          <p className="text-sm text-muted-foreground">
            {doc.fileName ?? 'Uploaded'} · {when(doc.uploadedAt)}
            {doc.status === 'rejected' && doc.reviewNote && ` · “${doc.reviewNote}”`}
          </p>
        )}
        {!doc && (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <FileWarning className="size-4" /> Waiting for the courier to upload it.
          </p>
        )}
      </div>
      {doc && (
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={view}>
            <Eye /> Open
          </Button>
          {doc.status !== 'approved' && (
            <Button
              size="sm"
              disabled={reviewing.isLoading}
              onClick={() => void decide('approved')}
            >
              <Check /> Approve
            </Button>
          )}
          {doc.status !== 'rejected' && (
            <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>
              <X /> Reject
            </Button>
          )}
        </div>
      )}
      {rejecting && (
        <NoteDialog
          title={`Reject the ${DOCUMENT_LABELS[kind].toLowerCase()}?`}
          description="Tell the courier what’s wrong so they can upload a better one."
          confirm="Reject document"
          pending={reviewing.isLoading}
          onClose={() => setRejecting(false)}
          onConfirm={(note) => decide('rejected', note)}
        />
      )}
    </div>
  );
}

function Notes({ courier }: { courier: Detail }) {
  const [save, saving] = useSetCourierNotesMutation();
  const [notes, setNotes] = useState(courier.opsNotes ?? '');
  const dirty = notes !== (courier.opsNotes ?? '');
  return (
    <section className="grid gap-2">
      <h2 className="text-lg font-semibold">Ops notes</h2>
      <p className="text-sm text-muted-foreground">Only Dishpatch staff see these.</p>
      <Textarea
        rows={3}
        maxLength={2000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        aria-label="Ops notes"
      />
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={!dirty || saving.isLoading}
        onClick={() =>
          void save({ id: courier.id, opsNotes: notes.trim() || null })
            .unwrap()
            .then(() => toast.success('Notes saved'))
            .catch((e: unknown) => toast.error(errorMessage(e)))
        }
      >
        Save notes
      </Button>
    </section>
  );
}
