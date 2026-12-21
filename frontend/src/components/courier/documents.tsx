'use client';

import {
  requiredDocuments,
  type Courier,
  type CourierDocument,
  type DocumentKind,
} from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { Check, Clock, Eye, FileUp, Loader2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { DOCUMENT_HELP, DOCUMENT_LABELS } from '@/lib/workforce';
import {
  useAddDocumentMutation,
  useMyDocumentLinkMutation,
  useSignDocumentUploadMutation,
} from '@/store/api/logistics-api';

const MAX_BYTES = 10 * 1024 * 1024;

/** The courier's required documents: upload, see the review, replace. */
export function DocumentsList({ courier }: { courier: Courier }) {
  const kinds = requiredDocuments(courier.vehicle);
  const byKind = new Map(courier.documents.map((d) => [d.kind, d]));
  return (
    <ul className="grid gap-2">
      {kinds.map((kind) => (
        <li key={kind}>
          <DocumentRow kind={kind} doc={byKind.get(kind) ?? null} />
        </li>
      ))}
    </ul>
  );
}

function DocumentRow({ kind, doc }: { kind: DocumentKind; doc: CourierDocument | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [sign] = useSignDocumentUploadMutation();
  const [add] = useAddDocumentMutation();
  const [link] = useMyDocumentLinkMutation();
  const [uploading, setUploading] = useState(false);

  async function upload(file: File) {
    if (file.size > MAX_BYTES) {
      toast.error('That file is over 10 MB. Try a smaller photo or PDF.');
      return;
    }
    setUploading(true);
    try {
      const signature = await sign().unwrap();
      const form = new FormData();
      form.append('file', file);
      form.append('api_key', signature.apiKey);
      form.append('timestamp', String(signature.timestamp));
      form.append('signature', signature.signature);
      form.append('folder', signature.folder);
      form.append('type', signature.type);
      const res = await fetch(signature.uploadUrl, { method: 'POST', body: form });
      if (!res.ok) throw new Error('The upload didn’t go through. Try again.');
      const uploaded = (await res.json()) as {
        public_id: string;
        format?: string;
        resource_type: 'image' | 'raw';
      };
      await add({
        kind,
        publicId: uploaded.public_id,
        format: uploaded.format ?? file.name.split('.').pop()?.toLowerCase() ?? 'pdf',
        resourceType: uploaded.resource_type === 'raw' ? 'raw' : 'image',
        fileName: file.name,
      }).unwrap();
      toast.success(`${DOCUMENT_LABELS[kind]} uploaded`);
    } catch (error) {
      toast.error(
        error instanceof Error && !('status' in error) ? error.message : errorMessage(error),
      );
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  }

  async function view() {
    try {
      const { url } = await link(doc!.id).unwrap();
      window.open(url, '_blank', 'noopener');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  const state = doc?.status ?? 'missing';
  const Icon = { missing: FileUp, pending: Clock, approved: Check, rejected: X }[state];
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-2xl border bg-card p-3.5',
        state === 'rejected' && 'border-destructive/40',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl',
          {
            missing: 'bg-muted text-muted-foreground',
            pending: 'bg-warning/15 text-warning',
            approved: 'bg-success/15 text-success',
            rejected: 'bg-destructive/12 text-destructive',
          }[state],
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {DOCUMENT_LABELS[kind]}
          {doc && (
            <Badge
              size="sm"
              variant={
                { pending: 'warning', approved: 'success', rejected: 'destructive' }[
                  doc.status
                ] as 'warning'
              }
            >
              {
                { pending: 'In review', approved: 'Approved', rejected: 'Needs a new upload' }[
                  doc.status
                ]
              }
            </Badge>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {doc?.status === 'rejected' && doc.reviewNote ? doc.reviewNote : DOCUMENT_HELP[kind]}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {doc?.status !== 'approved' && (
            <Button
              size="sm"
              variant={doc ? 'outline' : 'default'}
              disabled={uploading}
              onClick={() => input.current?.click()}
            >
              {uploading ? <Loader2 className="animate-spin" /> : <FileUp />}
              {uploading ? 'Uploading…' : doc ? 'Replace' : 'Upload'}
            </Button>
          )}
          {doc && (
            <Button size="sm" variant="ghost" onClick={view}>
              <Eye /> View
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*,application/pdf"
          capture={undefined}
          className="sr-only"
          aria-label={`Upload ${DOCUMENT_LABELS[kind]}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </div>
    </div>
  );
}
