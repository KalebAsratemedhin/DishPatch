'use client';

import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@dishpatch/ui/components/button';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { useSignImageUploadMutation } from '@/store/api/catalog-api';

const MAX_BYTES = 8 * 1024 * 1024;

export interface ImageValue {
  publicId: string;
  /** For showing it before the item is saved. */
  previewUrl: string;
}

/** Uploads straight to Cloudinary with a signature from Dishpatch; returns the image's id. */
export function ImageUpload({
  value,
  onChange,
  enabled = true,
  wide = false,
}: {
  value: ImageValue | null;
  onChange: (value: ImageValue | null) => void;
  /** False when the server is known to have no image storage. */
  enabled?: boolean;
  /** A landscape preview, for pictures shown as a banner. */
  wide?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [sign] = useSignImageUploadMutation();

  async function upload(file: File) {
    if (!file.type.startsWith('image/')) return toast.error('Choose an image file');
    if (file.size > MAX_BYTES) return toast.error('Images can be up to 8 MB');
    setUploading(true);
    try {
      const signature = await sign().unwrap();
      const form = new FormData();
      form.set('file', file);
      form.set('api_key', signature.apiKey);
      form.set('timestamp', String(signature.timestamp));
      form.set('signature', signature.signature);
      form.set('folder', signature.folder);
      const response = await fetch(signature.uploadUrl, { method: 'POST', body: form });
      const body = (await response.json()) as {
        public_id?: string;
        secure_url?: string;
        error?: { message?: string };
      };
      if (!response.ok || !body.public_id || !body.secure_url) {
        throw new Error(body.error?.message ?? 'The upload failed');
      }
      onChange({ publicId: body.public_id, previewUrl: body.secure_url });
    } catch (error) {
      toast.error(
        error instanceof Error && !('status' in error) ? error.message : errorMessage(error),
      );
    } finally {
      setUploading(false);
    }
  }

  if (!enabled) {
    return (
      <p className="rounded-xl bg-muted/50 px-3.5 py-2.5 text-sm text-muted-foreground">
        Photos aren’t set up on this server yet.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={uploading}
        className={cn(
          'group relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-dashed bg-muted/40 text-muted-foreground transition-colors hover:border-primary hover:text-primary focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
          wide ? 'aspect-video w-56' : 'size-24',
        )}
        aria-label={value ? 'Replace photo' : 'Add a photo'}
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote, already resized by Cloudinary
          <img src={value.previewUrl} alt="" className="size-full object-cover" />
        ) : (
          <ImagePlus className="size-6" />
        )}
        {uploading && (
          <span className="absolute inset-0 flex items-center justify-center bg-card/80">
            <Loader2 className="size-5 animate-spin text-primary" />
          </span>
        )}
      </button>
      <div className="grid gap-1.5">
        <p className="text-sm text-muted-foreground">
          {value ? 'Looks good. Click the photo to replace it.' : 'JPG, PNG or WebP, up to 8 MB.'}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => input.current?.click()}
          >
            {uploading ? 'Uploading…' : value ? 'Replace' : 'Upload photo'}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange(null)}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 /> Remove
            </Button>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void upload(file);
        }}
      />
    </div>
  );
}
