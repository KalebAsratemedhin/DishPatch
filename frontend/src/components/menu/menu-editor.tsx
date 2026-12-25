'use client';

import type { Catalog, MenuCategory, MenuItem } from '@dishpatch/contracts';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ImageIcon,
  Layers,
  MoreHorizontal,
  Pencil,
  Percent,
  Plus,
  Tags,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { SaveBar, SubmitButton } from '@/components/forms/form-section';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dishpatch/ui/components/dropdown-menu';
import { Input } from '@dishpatch/ui/components/input';
import { Switch } from '@dishpatch/ui/components/switch';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney, parseMoney, toAmount } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import {
  useDeleteCategoryMutation,
  useDeleteItemMutation,
  useReorderCategoriesMutation,
  useReorderItemsMutation,
  useSetPricesMutation,
  useUpdateItemMutation,
} from '@/store/api/catalog-api';
import { CategoryDialog } from './category-dialog';
import { ItemDialog } from './item-dialog';
import { PriceInput } from './price-input';
import { scheduleSummary } from '@dishpatch/ui/menu/format';
import { SortableList } from './sortable';

type Editing =
  | { kind: 'category'; category?: MenuCategory }
  | { kind: 'item'; item?: MenuItem; categoryId?: string }
  | null;

const move = (ids: string[], id: string, by: -1 | 1) => {
  const from = ids.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
};

/** Categories and items: drag to reorder, edit in dialogs, or edit every price at once. */
export function MenuEditor({ catalog, canEdit }: { catalog: Catalog; canEdit: boolean }) {
  const { active } = useActiveOrganization();
  const organizationId = active!.id;
  const [editing, setEditing] = useState<Editing>(null);
  const [pricing, setPricing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [percent, setPercent] = useState('');

  const [reorderCategories] = useReorderCategoriesMutation();
  const [reorderItems] = useReorderItemsMutation();
  const [setPrices, savingPrices] = useSetPricesMutation();
  const [updateItem] = useUpdateItemMutation();
  const [deleteItem] = useDeleteItemMutation();
  const [deleteCategory] = useDeleteCategoryMutation();
  const currency = catalog.currency;

  const itemsBy = useMemo(() => {
    const map = new Map<string, MenuItem[]>();
    for (const item of [...catalog.items].sort((a, b) => a.position - b.position)) {
      map.set(item.categoryId, [...(map.get(item.categoryId) ?? []), item]);
    }
    return map;
  }, [catalog.items]);
  const groupName = new Map(catalog.modifierGroups.map((g) => [g.id, g.name]));

  const changedPrices = catalog.items.flatMap((item) => {
    const draft = drafts[item.id];
    if (draft === undefined) return [];
    const priceMinor = parseMoney(draft, currency);
    return priceMinor !== null && priceMinor !== item.priceMinor
      ? [{ itemId: item.id, priceMinor }]
      : [];
  });
  const invalidPrices = Object.values(drafts).some((d) => parseMoney(d, currency) === null);

  function applyPercent() {
    const change = Number(percent.replace(',', '.'));
    if (!Number.isFinite(change) || change === 0) return;
    const next: Record<string, string> = {};
    for (const item of catalog.items) {
      const base = parseMoney(drafts[item.id] ?? toAmount(item.priceMinor, currency), currency);
      if (base === null) continue;
      next[item.id] = toAmount(Math.max(0, Math.round(base * (1 + change / 100))), currency);
    }
    setDrafts(next);
    setPercent('');
  }

  async function savePrices() {
    if (changedPrices.length === 0) return;
    try {
      await setPrices({ prices: changedPrices }).unwrap();
      toast.success(
        `${changedPrices.length} price${changedPrices.length === 1 ? '' : 's'} updated on every branch`,
      );
      setDrafts({});
      setPricing(false);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  const commitCategories = (ids: string[]) =>
    reorderCategories({ organizationId, ids })
      .unwrap()
      .catch((e: unknown) => toast.error(errorMessage(e)));
  const commitItems = (categoryId: string, ids: string[]) =>
    reorderItems({ organizationId, categoryId, ids })
      .unwrap()
      .catch((e: unknown) => toast.error(errorMessage(e)));

  if (catalog.categories.length === 0) {
    return (
      <>
        <EmptyState
          icon={UtensilsCrossed}
          title="Start your menu"
          description={
            canEdit
              ? 'Add a category first (Starters, Pizzas, Drinks…), then its items. Every branch shares this menu.'
              : 'Your organization’s owner hasn’t added a menu yet.'
          }
          action={
            canEdit && (
              <Button onClick={() => setEditing({ kind: 'category' })}>
                <Plus /> Add a category
              </Button>
            )
          }
        />
        {editing?.kind === 'category' && <CategoryDialog onClose={() => setEditing(null)} />}
      </>
    );
  }

  const categoryIds = catalog.categories.map((c) => c.id);

  return (
    // grid-cols-1: a long description is cut off instead of widening the page.
    <div className="grid grid-cols-1 gap-5">
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          {pricing ? (
            <>
              <div className="flex items-center gap-2 rounded-2xl border bg-card p-1.5 pl-3.5">
                <Percent className="size-4 text-muted-foreground" aria-hidden />
                <span className="text-sm text-muted-foreground">Adjust all by</span>
                <Input
                  value={percent}
                  onChange={(e) => setPercent(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), applyPercent())}
                  placeholder="e.g. 5 or -10"
                  aria-label="Percent change"
                  className="h-8 w-28 rounded-lg text-sm"
                />
                <Button size="xs" variant="secondary" onClick={applyPercent}>
                  Apply
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                Rounded to the nearest {currency === 'JPY' ? 'yen' : 'cent'}. Nothing changes until
                you save.
              </p>
            </>
          ) : (
            <>
              <Button onClick={() => setEditing({ kind: 'item', categoryId: categoryIds[0] })}>
                <Plus /> New item
              </Button>
              <Button variant="outline" onClick={() => setEditing({ kind: 'category' })}>
                <Tags /> New category
              </Button>
            </>
          )}
          <Button
            variant={pricing ? 'ghost' : 'outline'}
            className="ml-auto"
            onClick={() => {
              setPricing((on) => !on);
              setDrafts({});
            }}
          >
            {pricing ? 'Cancel' : 'Edit prices'}
          </Button>
        </div>
      )}

      <SortableList
        items={catalog.categories}
        onReorder={commitCategories}
        disabled={!canEdit || pricing}
        className="grid grid-cols-1 gap-5"
      >
        {(category, handle) => {
          const items = itemsBy.get(category.id) ?? [];
          return (
            <section className="overflow-hidden rounded-[1.25rem] border bg-card shadow-xs">
              <header className="flex items-center gap-2 border-b bg-muted/35 py-2.5 pr-3 pl-2">
                {handle ?? <span className="w-2" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-lg font-semibold">{category.name}</h2>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {items.length}
                    </span>
                    {category.schedule && (
                      <Badge variant="outline">
                        <CalendarClock /> {scheduleSummary(category.schedule)}
                      </Badge>
                    )}
                  </div>
                  {category.description && (
                    <p className="truncate text-sm text-muted-foreground">{category.description}</p>
                  )}
                </div>
                {canEdit && !pricing && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditing({ kind: 'item', categoryId: category.id })}
                    >
                      <Plus /> Item
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button variant="ghost" size="icon-sm" aria-label="Category actions" />
                        }
                      >
                        <MoreHorizontal />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => setEditing({ kind: 'category', category })}
                        >
                          <Pencil /> Edit category
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={categoryIds[0] === category.id}
                          onClick={() => {
                            const next = move(categoryIds, category.id, -1);
                            if (next) void commitCategories(next);
                          }}
                        >
                          <ArrowUp /> Move up
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={categoryIds.at(-1) === category.id}
                          onClick={() => {
                            const next = move(categoryIds, category.id, 1);
                            if (next) void commitCategories(next);
                          }}
                        >
                          <ArrowDown /> Move down
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={items.length > 0}
                          onClick={() =>
                            deleteCategory(category.id)
                              .unwrap()
                              .then(() => toast.success(`${category.name} deleted`))
                              .catch((e: unknown) => toast.error(errorMessage(e)))
                          }
                        >
                          <Trash2 /> {items.length > 0 ? 'Empty it to delete' : 'Delete'}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}
              </header>

              {items.length === 0 ? (
                <div className="flex items-center justify-between gap-3 px-5 py-6 text-sm text-muted-foreground">
                  No items yet.
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditing({ kind: 'item', categoryId: category.id })}
                    >
                      <Plus /> Add the first
                    </Button>
                  )}
                </div>
              ) : (
                <SortableList
                  items={items}
                  onReorder={(ids) => void commitItems(category.id, ids)}
                  disabled={!canEdit || pricing}
                  className="divide-y divide-border/70"
                >
                  {(item, itemHandle) => (
                    <div
                      className={cn(
                        'flex items-center gap-3 bg-card py-3 pr-4 pl-2 transition-colors hover:bg-muted/25',
                        !item.available && 'bg-muted/20',
                      )}
                    >
                      {itemHandle ?? <span className="w-2" />}
                      <Thumb item={item} />
                      <button
                        type="button"
                        disabled={!canEdit || pricing}
                        onClick={() => setEditing({ kind: 'item', item })}
                        className="min-w-0 flex-1 text-left disabled:cursor-default"
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'font-medium',
                              !item.available && 'text-muted-foreground line-through',
                            )}
                          >
                            {item.name}
                          </span>
                          {!item.available && <Badge size="sm">Off everywhere</Badge>}
                          {item.schedule && (
                            <Badge size="sm" variant="outline">
                              <CalendarClock /> {scheduleSummary(item.schedule)}
                            </Badge>
                          )}
                        </span>
                        <span className="mt-0.5 flex items-center gap-3 text-sm text-muted-foreground">
                          {item.description && <span className="truncate">{item.description}</span>}
                          {item.modifierGroupIds.length > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-1">
                              <Layers className="size-3.5" aria-hidden />
                              {item.modifierGroupIds
                                .map((id) => groupName.get(id))
                                .filter(Boolean)
                                .join(', ')}
                            </span>
                          )}
                        </span>
                      </button>

                      {pricing ? (
                        <div className="w-32">
                          <PriceInput
                            size="sm"
                            currency={currency}
                            value={drafts[item.id] ?? toAmount(item.priceMinor, currency)}
                            onChange={(e) =>
                              setDrafts((d) => ({ ...d, [item.id]: e.target.value }))
                            }
                            aria-label={`${item.name} price`}
                            aria-invalid={
                              drafts[item.id] !== undefined &&
                              parseMoney(drafts[item.id]!, currency) === null
                            }
                            className={cn(
                              changedPrices.some((p) => p.itemId === item.id) &&
                                'border-primary bg-primary/5',
                            )}
                          />
                        </div>
                      ) : (
                        <>
                          <span className="hidden text-sm text-muted-foreground tabular-nums sm:inline">
                            {item.prepTimeMinutes} min
                          </span>
                          <span className="w-20 text-right font-medium tabular-nums">
                            {formatMoney(item.priceMinor, currency)}
                          </span>
                          {canEdit && (
                            <>
                              <Switch
                                checked={item.available}
                                aria-label={`${item.name} available everywhere`}
                                onCheckedChange={(available) =>
                                  updateItem({ id: item.id, organizationId, body: { available } })
                                    .unwrap()
                                    .then(() =>
                                      toast.success(
                                        available
                                          ? `${item.name} is back on the menu`
                                          : `${item.name} is off every branch’s menu`,
                                      ),
                                    )
                                    .catch((e: unknown) => toast.error(errorMessage(e)))
                                }
                              />
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={`${item.name} actions`}
                                    />
                                  }
                                >
                                  <MoreHorizontal />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onClick={() => setEditing({ kind: 'item', item })}
                                  >
                                    <Pencil /> Edit
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    disabled={items[0]?.id === item.id}
                                    onClick={() => {
                                      const next = move(
                                        items.map((i) => i.id),
                                        item.id,
                                        -1,
                                      );
                                      if (next) void commitItems(category.id, next);
                                    }}
                                  >
                                    <ArrowUp /> Move up
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    disabled={items.at(-1)?.id === item.id}
                                    onClick={() => {
                                      const next = move(
                                        items.map((i) => i.id),
                                        item.id,
                                        1,
                                      );
                                      if (next) void commitItems(category.id, next);
                                    }}
                                  >
                                    <ArrowDown /> Move down
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onClick={() => {
                                      if (!window.confirm(`Delete ${item.name} from every branch?`))
                                        return;
                                      deleteItem(item.id)
                                        .unwrap()
                                        .then(() => toast.success(`${item.name} deleted`))
                                        .catch((e: unknown) => toast.error(errorMessage(e)));
                                    }}
                                  >
                                    <Trash2 /> Delete
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </SortableList>
              )}
            </section>
          );
        }}
      </SortableList>

      {pricing && (
        <SaveBar
          dirty={changedPrices.length > 0}
          note={
            invalidPrices
              ? 'Fix the highlighted prices'
              : `${changedPrices.length} price${changedPrices.length === 1 ? '' : 's'} changed`
          }
        >
          <Button variant="ghost" size="sm" onClick={() => setDrafts({})}>
            Reset
          </Button>
          <SubmitButton
            type="button"
            size="sm"
            pending={savingPrices.isLoading}
            disabled={invalidPrices || changedPrices.length === 0}
            onClick={savePrices}
          >
            Save prices
          </SubmitButton>
        </SaveBar>
      )}

      {editing?.kind === 'category' && (
        <CategoryDialog category={editing.category} onClose={() => setEditing(null)} />
      )}
      {editing?.kind === 'item' && (
        <ItemDialog
          catalog={catalog}
          item={editing.item}
          categoryId={editing.categoryId}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function Thumb({ item }: { item: MenuItem }) {
  return item.image ? (
    // eslint-disable-next-line @next/next/no-img-element -- Cloudinary serves it resized
    <img
      src={item.image.thumbUrl}
      alt=""
      className={cn('size-12 shrink-0 rounded-xl object-cover', !item.available && 'grayscale')}
    />
  ) : (
    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground/60">
      <ImageIcon className="size-4" aria-hidden />
    </span>
  );
}
