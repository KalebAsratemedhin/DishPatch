'use client';

import type { PublicMenu, PublicMenuItem } from '@dishpatch/contracts';
import { Clock, ExternalLink, ImageIcon, Link2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import { useStorefrontUrl } from '@/hooks/use-storefront-url';
import { useGetPublicMenuQuery } from '@/store/api/catalog-api';
import { DishDialog } from '@dishpatch/ui/menu/dish-dialog';
import { scheduleSummary } from '@dishpatch/ui/menu/format';

/** The branch's menu exactly as a customer channel receives it (the public, cached read). */
export function MenuPreview({ branchId }: { branchId: string }) {
  const menu = useGetPublicMenuQuery(branchId, { refetchOnMountOrArgChange: true });
  const [open, setOpen] = useState<PublicMenuItem | null>(null);
  const storefrontUrl = useStorefrontUrl();

  if (menu.isLoading) return <FullPageSpinner label="Loading the menu" />;
  if (!menu.data) {
    return <p className="text-sm text-destructive">{errorMessage(menu.error)}</p>;
  }
  const m = menu.data;

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          What customers see on this branch’s ordering page. Sold-out dishes stay listed but can’t
          be ordered.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => menu.refetch()}
            disabled={menu.isFetching}
          >
            <RefreshCw className={cn(menu.isFetching && 'animate-spin')} /> Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!storefrontUrl}
            onClick={() =>
              navigator.clipboard
                .writeText(`${storefrontUrl}/${branchId}`)
                .then(() => toast.success('Ordering link copied'))
                .catch(() => toast.error('Couldn’t copy the link'))
            }
          >
            <Link2 /> Copy ordering link
          </Button>
          <a
            href={storefrontUrl ? `${storefrontUrl}/${branchId}` : undefined}
            target="_blank"
            rel="noreferrer"
            aria-disabled={!storefrontUrl}
            className={buttonVariants({ size: 'sm' })}
          >
            <ExternalLink /> Open ordering page
          </a>
        </div>
      </div>

      <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-[1.75rem] border bg-background shadow-[0_24px_60px_-30px_rgb(43_27_20/0.35)]">
        <header className="bg-espresso px-6 pt-8 pb-6 text-cream sm:px-8">
          <p className="text-xs tracking-[0.2em] text-cream/60 uppercase">Order from</p>
          <h2 className="mt-1 text-3xl font-semibold">{m.branchName}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <StatusChip menu={m} />
            <span className="text-cream/60">Prices in {m.currency}</span>
          </div>
        </header>

        {m.categories.length === 0 ? (
          <p className="px-8 py-16 text-center text-muted-foreground">
            Nothing on the menu here yet.
          </p>
        ) : (
          <>
            <nav className="sticky top-0 z-10 flex gap-1.5 overflow-x-auto border-b bg-background/95 px-6 py-3 [scrollbar-width:none] sm:px-8">
              {m.categories.map((c) => (
                <a
                  key={c.id}
                  href={`#preview-${c.id}`}
                  className="h-8 shrink-0 rounded-lg px-3 text-sm leading-8 whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  {c.name}
                </a>
              ))}
            </nav>
            <div className="grid grid-cols-1 gap-10 px-6 py-8 sm:px-8">
              {m.categories.map((c) => (
                <section key={c.id} id={`preview-${c.id}`} className="scroll-mt-16">
                  <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3 className="text-xl font-semibold">{c.name}</h3>
                    {c.schedule && (
                      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                        <Clock className="size-3.5" /> {scheduleSummary(c.schedule)}
                      </span>
                    )}
                    {c.description && (
                      <p className="w-full text-sm text-muted-foreground">{c.description}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {c.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setOpen(item)}
                        className={cn(
                          'flex gap-4 rounded-2xl border bg-card p-3 text-left transition-colors hover:border-input-hover focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
                          !item.availableNow && 'opacity-60',
                        )}
                      >
                        <span className="min-w-0 flex-1 py-1 pl-1">
                          <span className="block font-medium">{item.name}</span>
                          {item.description && (
                            <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">
                              {item.description}
                            </span>
                          )}
                          <span className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold tabular-nums">
                              {formatMoney(item.priceMinor, m.currency)}
                            </span>
                            {item.unavailableReason === 'sold_out' && (
                              <Badge size="sm" variant="destructive">
                                Sold out
                              </Badge>
                            )}
                            {item.unavailableReason === 'not_now' && (
                              <Badge size="sm">
                                {item.schedule ? scheduleSummary(item.schedule) : 'Not now'}
                              </Badge>
                            )}
                          </span>
                        </span>
                        {item.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it
                          <img
                            src={item.image.thumbUrl}
                            alt=""
                            className="size-24 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <span className="flex size-24 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground/50">
                            <ImageIcon className="size-5" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </div>

      {open && <DishDialog item={open} currency={m.currency} onClose={() => setOpen(null)} />}
    </div>
  );
}

function StatusChip({ menu }: { menu: PublicMenu }) {
  const [label, tone] = !menu.acceptingOrders
    ? ['Not taking orders', 'bg-saffron/20 text-saffron']
    : menu.openNow
      ? ['Open now', 'bg-success/20 text-[#8fe0b0]']
      : ['Closed now', 'bg-cream/10 text-cream/80'];
  return <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', tone)}>{label}</span>;
}
