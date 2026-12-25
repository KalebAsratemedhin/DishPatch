'use client';

import {
  publicOrderBody,
  type Address,
  type CustomerAddress,
  type GeoPoint,
  type RatingSummary,
  type CartProblem,
  type Fulfillment,
  type PlacedOrder,
  type PublicMenu,
  type PublicMenuItem,
} from '@dishpatch/contracts';
import {
  Bike,
  CheckCircle2,
  Clock,
  ImageIcon,
  Mail,
  MapPin,
  Minus,
  Phone,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { skipToken } from '@reduxjs/toolkit/query';
import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChoiceCards } from '@dishpatch/ui/components/choice-cards';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { DishDialog } from '@dishpatch/ui/menu/dish-dialog';
import { scheduleSummary } from '@dishpatch/ui/menu/format';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { Input } from '@dishpatch/ui/components/input';
import { Sheet } from '@dishpatch/ui/components/sheet';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorCode, errorDetails, errorMessage, errorStatus } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import { cartKey, startPaying } from '@/lib/cart';
import {
  useAddAddressMutation,
  useAddressesQuery,
  useGetMenuQuery,
  useDeliveryQuoteQuery,
  usePaymentOptionsQuery,
  usePlaceOrderMutation,
  useRestaurantReviewsQuery,
  useSession,
} from '@/store';
import { AddressMap } from './address-map';
import { RestaurantReviews } from './restaurant-reviews';
import { RatingPill } from '@dishpatch/ui/components/stars';

/** What the cart keeps between visits: ids only, re-read against the live menu. */
interface SavedLine {
  itemId: string;
  optionIds: string[];
  quantity: number;
}
interface Line extends SavedLine {
  item: PublicMenuItem;
}
interface Contact {
  name: string;
  phone: string;
  email: string;
}

const CONTACT_KEY = 'dishpatch.customer';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const unitPrice = (line: Line) =>
  line.item.priceMinor +
  line.item.modifierGroups
    .flatMap((g) => g.options)
    .filter((o) => line.optionIds.includes(o.id))
    .reduce((sum, o) => sum + o.priceDeltaMinor, 0);

const optionNames = (line: Line) =>
  line.item.modifierGroups
    .flatMap((g) => g.options)
    .filter((o) => line.optionIds.includes(o.id))
    .map((o) => o.name)
    .join(', ');

/** A branch's public ordering page: browse the live menu, build a cart, check out. No sign-in. */
export function OrderingPage({ branchId }: { branchId: string }) {
  const menu = useGetMenuQuery(branchId, { refetchOnFocus: true });

  // `currentData`: when switching branch, never the previous branch's menu.
  if (!menu.currentData && menu.isFetching) return <FullPageSpinner label="Loading the menu" />;
  if (!menu.currentData) {
    const missing = errorStatus(menu.error) === 404;
    return (
      <FullPageMessage
        title={missing ? 'We couldn’t find this restaurant' : 'The menu didn’t load'}
        description={missing ? 'Check the link you were given.' : errorMessage(menu.error)}
        action={!missing && <Button onClick={() => menu.refetch()}>Try again</Button>}
      />
    );
  }
  // Keyed: each branch has its own cart.
  return <Storefront key={branchId} menu={menu.currentData} refetch={() => menu.refetch()} />;
}

function Storefront({ menu, refetch }: { menu: PublicMenu; refetch: () => void }) {
  const items = useMemo(
    () => new Map(menu.categories.flatMap((c) => c.items).map((i) => [i.id, i])),
    [menu.categories],
  );
  // Mounted only once the menu has loaded (in the browser), so storage can be read directly.
  const [saved, setSaved] = useState<SavedLine[]>(() => readJson(cartKey(menu.branchId), []));
  const [open, setOpen] = useState<PublicMenuItem | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  const reviews = useRestaurantReviewsQuery({ restaurantId: menu.restaurantId });
  const dishRatings = reviews.data?.dishes ?? {};
  // The best-rated dishes on today's menu (two ratings or more).
  const favourites = [...items.values()]
    .filter((item) => item.availableNow && (dishRatings[item.id]?.count ?? 0) >= 2)
    .sort((a, b) => dishRatings[b.id]!.average - dishRatings[a.id]!.average)
    .slice(0, 4);
  const photos = [...items.values()].flatMap((item) => (item.image ? [item.image.url] : []));

  useEffect(() => {
    localStorage.setItem(cartKey(menu.branchId), JSON.stringify(saved));
  }, [menu.branchId, saved]);
  useEffect(() => {
    document.title = `${menu.restaurantName} · Order online`;
  }, [menu.restaurantName]);

  // Lines whose dish has left the menu drop out; sold-out ones stay so the customer sees why.
  const lines: Line[] = saved.flatMap((l) => {
    const item = items.get(l.itemId);
    return item ? [{ ...l, item }] : [];
  });
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  const total = lines.reduce((sum, l) => sum + unitPrice(l) * l.quantity, 0);
  const canOrder = menu.acceptingOrders && menu.openNow;

  function add(item: PublicMenuItem, optionIds: string[], quantity: number) {
    const ids = [...optionIds].sort();
    setSaved((current) => {
      const same = current.find((l) => l.itemId === item.id && l.optionIds.join() === ids.join());
      if (same) {
        return current.map((l) =>
          l === same ? { ...l, quantity: Math.min(50, l.quantity + quantity) } : l,
        );
      }
      return [...current, { itemId: item.id, optionIds: ids, quantity }];
    });
  }
  const setQuantity = (index: number, quantity: number) =>
    setSaved((current) =>
      current
        .filter((l) => items.has(l.itemId))
        .map((l, i) => (i === index ? { ...l, quantity: Math.min(50, quantity) } : l))
        .filter((l) => l.quantity > 0),
    );

  if (placed) {
    return (
      <Confirmation
        order={placed}
        branchName={menu.restaurantName}
        onAgain={() => {
          setPlaced(null);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col bg-background">
      <header className="relative overflow-hidden bg-espresso text-cream">
        {menu.coverUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it */}
            <img src={menu.coverUrl} alt="" className="absolute inset-0 size-full object-cover" />
            {/* Keeps the text readable on any picture. */}
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-t from-espresso via-espresso/75 to-espresso/30"
            />
          </>
        ) : (
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-[#e07a5c]/20 blur-3xl"
          />
        )}
        <div
          className={cn(
            'relative mx-auto grid w-full max-w-6xl items-end gap-8 px-5 pt-10 pb-10 sm:px-8 lg:grid-cols-[1fr_auto]',
            menu.coverUrl && 'pt-32 sm:pt-44',
          )}
        >
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <OpenChip menu={menu} />
              {reviews.data?.summary && (
                <a href="#reviews" className="rounded-md hover:underline">
                  <RatingPill rating={reviews.data.summary} onDark />
                </a>
              )}
            </p>
            <h1 className="mt-3 font-heading text-4xl leading-tight font-semibold text-balance sm:text-5xl">
              {menu.restaurantName}
            </h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-cream/75">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" />
                {menu.branchName.toLowerCase() !== menu.restaurantName.toLowerCase() &&
                  `${menu.branchName} · `}
                {menu.address.line1}, {menu.address.city}
              </span>
              {menu.phone && (
                <a
                  href={`tel:${menu.phone.replace(/\s+/g, '')}`}
                  className="inline-flex items-center gap-1.5 hover:text-cream"
                >
                  <Phone className="size-4" /> {menu.phone}
                </a>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Bike className="size-4" /> Pickup or delivery
              </span>
            </p>
          </div>
          {!menu.coverUrl && photos.length >= 2 && (
            <div aria-hidden className="hidden gap-2 lg:flex">
              {photos.slice(0, 3).map((url, i) => (
                // eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it
                <img
                  key={url}
                  src={url}
                  alt=""
                  className={cn(
                    'h-36 w-28 rounded-2xl object-cover shadow-[0_20px_40px_-20px_rgb(0_0_0/0.6)] ring-1 ring-cream/10',
                    i === 1 && '-translate-y-4',
                  )}
                />
              ))}
            </div>
          )}
        </div>
      </header>

      {menu.branches.length > 1 && <Branches menu={menu} />}

      <nav className="sticky top-16 z-20 border-b bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-6xl gap-1.5 overflow-x-auto px-5 py-3 [scrollbar-width:none] sm:px-8">
          {favourites.length > 0 && (
            <a
              href="#favourites"
              className="h-8 shrink-0 rounded-lg px-3 text-sm leading-8 whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Favourites
            </a>
          )}
          {menu.categories.map((c) => (
            <a
              key={c.id}
              href={`#cat-${c.id}`}
              className="h-8 shrink-0 rounded-lg px-3 text-sm leading-8 whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {c.name}
            </a>
          ))}
          <a
            href="#reviews"
            className="ml-auto h-8 shrink-0 rounded-lg px-3 text-sm leading-8 whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Reviews
          </a>
        </div>
      </nav>

      <main className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-8 px-5 py-8 pb-28 sm:px-8 lg:grid-cols-[1fr_22rem] lg:pb-12">
        <div className="grid gap-10">
          {!canOrder && (
            <p className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
              {menu.acceptingOrders
                ? `${menu.branchName} is closed right now. You can look through the menu and order when it opens.`
                : `${menu.branchName} isn’t taking orders right now. Please try again a little later.`}
            </p>
          )}
          {menu.categories.length === 0 && (
            <p className="py-16 text-center text-muted-foreground">Nothing on the menu here yet.</p>
          )}
          {favourites.length > 0 && (
            <section id="favourites" className="scroll-mt-32">
              <h2 className="mb-4 flex items-center gap-2 font-heading text-2xl font-semibold">
                <Sparkles className="size-5 text-saffron" /> Customer favourites
              </h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {favourites.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setOpen(item)}
                    className="group grid content-start gap-2 rounded-2xl text-left focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none"
                  >
                    {item.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it
                      <img
                        src={item.image.url}
                        alt=""
                        className="aspect-square w-full rounded-2xl object-cover transition-transform group-hover:scale-[1.02]"
                      />
                    ) : (
                      <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-muted text-muted-foreground/40">
                        <ImageIcon className="size-6" />
                      </span>
                    )}
                    <span className="truncate font-medium">{item.name}</span>
                    <span className="flex items-center justify-between gap-2 text-sm">
                      <span className="tabular-nums">
                        {formatMoney(item.priceMinor, menu.currency)}
                      </span>
                      <RatingPill rating={dishRatings[item.id]} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {menu.categories.map((c) => (
            <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-32">
              <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="font-heading text-2xl font-semibold">{c.name}</h2>
                {c.schedule && (
                  <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                    <Clock className="size-3.5" /> {scheduleSummary(c.schedule)}
                  </span>
                )}
                {c.description && (
                  <p className="w-full text-sm text-muted-foreground">{c.description}</p>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {c.items.map((item) => (
                  <DishCard
                    key={item.id}
                    item={item}
                    currency={menu.currency}
                    rating={dishRatings[item.id]}
                    inCart={saved
                      .filter((l) => l.itemId === item.id)
                      .reduce((n, l) => n + l.quantity, 0)}
                    onOpen={() => setOpen(item)}
                  />
                ))}
              </div>
            </section>
          ))}
          <RestaurantReviews restaurantId={menu.restaurantId} first={reviews.data} />
        </div>

        <aside className="hidden rounded-[1.5rem] border bg-card p-5 lg:sticky lg:top-32 lg:grid lg:gap-4">
          <h2 className="font-heading text-xl font-semibold">Your order</h2>
          <CartLines lines={lines} currency={menu.currency} onQuantity={setQuantity} />
          {lines.length > 0 && (
            <>
              <div className="flex justify-between border-t pt-3 font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{formatMoney(total, menu.currency)}</span>
              </div>
              <Button size="lg" disabled={!canOrder} onClick={() => setCheckout(true)}>
                Check out
              </Button>
            </>
          )}
        </aside>
      </main>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur-sm lg:hidden">
          <Button size="lg" className="w-full justify-between" onClick={() => setCheckout(true)}>
            <span>
              View order · {count} {count === 1 ? 'item' : 'items'}
            </span>
            <span className="tabular-nums">{formatMoney(total, menu.currency)}</span>
          </Button>
        </div>
      )}

      {open && (
        <DishDialog
          item={open}
          currency={menu.currency}
          onClose={() => setOpen(null)}
          onAdd={
            canOrder
              ? (optionIds, quantity) => {
                  add(open, optionIds, quantity);
                  setOpen(null);
                }
              : undefined
          }
        />
      )}

      <Checkout
        open={checkout}
        onOpenChange={setCheckout}
        menu={menu}
        lines={lines}
        total={total}
        canOrder={canOrder}
        onQuantity={setQuantity}
        onProblem={refetch}
        onPlaced={(order) => {
          setSaved([]);
          setCheckout(false);
          setPlaced(order);
          window.scrollTo({ top: 0 });
        }}
      />
    </div>
  );
}

/** The restaurant's branches, to order from another one. Each has its own prices and cart. */
function Branches({ menu }: { menu: PublicMenu }) {
  return (
    <section aria-labelledby="branches" className="border-b bg-muted/30">
      <div className="mx-auto w-full max-w-6xl px-5 py-5 sm:px-8">
        <h2 id="branches" className="font-heading text-lg font-semibold">
          {menu.branches.length} branches
        </h2>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {menu.branches.map((b) => {
            const current = b.branchId === menu.branchId;
            const open = b.acceptingOrders && b.openNow;
            return (
              <li key={b.branchId}>
                <Link
                  href={`/${b.branchId}`}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    'flex h-full items-start gap-3 rounded-2xl border bg-card p-3.5 transition-colors hover:border-input-hover focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
                    current && 'border-primary bg-primary/5',
                  )}
                >
                  <MapPin
                    className={cn(
                      'mt-0.5 size-4 shrink-0',
                      current ? 'text-primary' : 'text-muted-foreground',
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{b.name}</span>
                    <span className="block text-sm break-words text-muted-foreground">
                      {b.address.line1}, {b.address.city}
                    </span>
                    {current && (
                      <span className="mt-1 block text-xs font-medium text-primary">
                        You’re ordering from here
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 rounded-md px-2 py-0.5 text-xs font-medium',
                      open
                        ? 'bg-success/15 text-success'
                        : b.acceptingOrders
                          ? 'bg-muted text-muted-foreground'
                          : 'bg-warning/15 text-warning',
                    )}
                  >
                    {open ? 'Open now' : b.acceptingOrders ? 'Closed now' : 'Not taking orders'}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function OpenChip({ menu }: { menu: PublicMenu }) {
  const [label, tone] = !menu.acceptingOrders
    ? ['Not taking orders', 'bg-saffron/20 text-saffron']
    : menu.openNow
      ? ['Open now', 'bg-success/20 text-[#8fe0b0]']
      : ['Closed now', 'bg-cream/10 text-cream/80'];
  return <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', tone)}>{label}</span>;
}

function DishCard({
  item,
  currency,
  rating,
  inCart,
  onOpen,
}: {
  item: PublicMenuItem;
  currency: string;
  rating: RatingSummary | undefined;
  inCart: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'flex gap-4 rounded-2xl border bg-card p-3 text-left transition-colors hover:border-input-hover focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
        inCart > 0 && 'border-primary/50',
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
            {formatMoney(item.priceMinor, currency)}
          </span>
          <RatingPill rating={rating} className="text-xs" />
          {item.unavailableReason === 'sold_out' && (
            <Badge size="sm" variant="destructive">
              Sold out
            </Badge>
          )}
          {item.unavailableReason === 'not_now' && (
            <Badge size="sm">{item.schedule ? scheduleSummary(item.schedule) : 'Not now'}</Badge>
          )}
          {inCart > 0 && (
            <Badge size="sm" variant="primary">
              {inCart} in your order
            </Badge>
          )}
        </span>
      </span>
      {item.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it
        <img
          src={item.image.thumbUrl}
          alt=""
          className="size-24 shrink-0 rounded-xl object-cover sm:size-28"
        />
      ) : (
        <span className="flex size-24 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground/50 sm:size-28">
          <ImageIcon className="size-5" />
        </span>
      )}
    </button>
  );
}

function CartLines({
  lines,
  currency,
  onQuantity,
  problems,
}: {
  lines: Line[];
  currency: string;
  onQuantity: (index: number, quantity: number) => void;
  /** Messages from the last attempt, by line. */
  problems?: Map<number, string>;
}) {
  if (lines.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
        Your order is empty. Tap a dish to add it.
      </p>
    );
  }
  return (
    <ul className="grid gap-3">
      {lines.map((line, i) => {
        const problem =
          problems?.get(i) ??
          (line.item.unavailableReason === 'sold_out'
            ? 'Sold out: remove it to continue'
            : line.item.unavailableReason === 'not_now'
              ? 'Not served right now: remove it to continue'
              : undefined);
        return (
          <li key={`${line.itemId}:${line.optionIds.join()}`} className="grid gap-1.5">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{line.item.name}</p>
                {line.optionIds.length > 0 && (
                  <p className="text-sm text-muted-foreground">{optionNames(line)}</p>
                )}
              </div>
              <span className="text-sm font-medium tabular-nums">
                {formatMoney(unitPrice(line) * line.quantity, currency)}
              </span>
            </div>
            <div className="flex items-center gap-1 self-start rounded-lg border">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={line.quantity === 1 ? `Remove ${line.item.name}` : 'One less'}
                onClick={() => onQuantity(i, line.quantity - 1)}
              >
                {line.quantity === 1 ? <Trash2 /> : <Minus />}
              </Button>
              <span className="w-6 text-center text-sm tabular-nums">{line.quantity}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="One more"
                disabled={line.quantity >= 50}
                onClick={() => onQuantity(i, line.quantity + 1)}
              >
                <Plus />
              </Button>
            </div>
            {problem && <p className="text-sm font-medium text-destructive">{problem}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function Checkout({
  open,
  onOpenChange,
  menu,
  lines,
  total,
  canOrder,
  onQuantity,
  onProblem,
  onPlaced,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  menu: PublicMenu;
  lines: Line[];
  total: number;
  canOrder: boolean;
  onQuantity: (index: number, quantity: number) => void;
  onProblem: () => void;
  onPlaced: (order: PlacedOrder) => void;
}) {
  const session = useSession();
  const [contact, setContact] = useState<Contact>(() =>
    readJson(CONTACT_KEY, { name: '', phone: '', email: '' }),
  );
  // A signed-in customer's details win over what this browser remembered.
  const account = session.customer;
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  if (account && filledFrom !== account.id) {
    setFilledFrom(account.id);
    setContact({ name: account.name, email: account.email, phone: account.phone ?? '' });
  }
  const [fulfillment, setFulfillment] = useState<Fulfillment>('pickup');
  const [address, setAddress] = useState({
    line1: '',
    line2: '',
    postalCode: '',
    city: '',
    country: '',
    instructions: '',
    // The pin on the map: where the courier goes (else the address is looked up on submit).
    location: null as GeoPoint | null,
  });
  const signedIn = session.status === 'signed-in';
  const saved = useAddressesQuery(undefined, { skip: !signedIn }).data ?? [];
  // A saved address's id, or 'new' to type one in.
  const [choice, setChoice] = useState<string | null>(null);
  const chosen = saved.find((a) => a.id === choice) ?? null;
  if (choice === null && saved.length > 0) setChoice(saved[0]!.id);
  const [saveAs, setSaveAs] = useState<string | null>(null);
  const [addAddress] = useAddAddressMutation();
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Map<number, string>>(() => new Map());
  // One key per attempt to buy this cart: a retry after a dropped connection can't order twice.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [place, placing] = usePlaceOrderMutation();
  const payment = usePaymentOptionsQuery(menu.branchId, { refetchOnMountOrArgChange: true });
  const payOnline = payment.data?.online ?? false;
  // Paid online, delivery costs extra by distance. A saved address or a pin is priced at once; a
  // typed one when they press the button (address lookups aren't for every keystroke).
  // The same address as the order's, so that both find the same place.
  const typed = {
    line1: address.line1.trim(),
    line2: address.line2.trim() || undefined,
    city: address.city.trim(),
    postalCode: address.postalCode.trim() || undefined,
    country: address.country.trim(),
  };
  const [pricedAddress, setPricedAddress] = useState<string | null>(null);
  const pin = chosen ? chosen.location : address.location;
  const priceFor = pin
    ? { location: pin }
    : chosen
      ? {
          address: {
            line1: chosen.line1,
            line2: chosen.line2 ?? undefined,
            city: chosen.city,
            postalCode: chosen.postalCode ?? undefined,
            country: chosen.country,
          },
        }
      : pricedAddress === JSON.stringify(typed)
        ? { address: typed }
        : null;
  const paysDelivery = payOnline && fulfillment === 'delivery';
  const quote = useDeliveryQuoteQuery(
    paysDelivery && priceFor ? { branchId: menu.branchId, ...priceFor } : skipToken,
  );
  const delivery = paysDelivery && priceFor ? quote.currentData : undefined;
  const pricing = paysDelivery && priceFor !== null && quote.isFetching;
  const priceError = paysDelivery && priceFor && !pricing ? quote.error : undefined;
  const toPay = total + (delivery?.feeMinor ?? 0);
  // On the way to the payment page.
  const [leaving, setLeaving] = useState(false);
  // Back from the payment page with the browser's Back button: the page may be as it was left.
  useEffect(() => {
    const back = (event: PageTransitionEvent) => event.persisted && setLeaving(false);
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);

  const blocked = lines.some((l) => !l.item.availableNow);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validate(publicOrderBody, {
      channel: 'web',
      payOnline,
      fulfillment,
      customer: contact,
      deliveryAddress:
        fulfillment !== 'delivery'
          ? null
          : chosen
            ? fromSaved(chosen)
            : { ...address, location: address.location ?? undefined },
      items: lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, optionIds: l.optionIds })),
      notes,
    });
    setErrors(result.errors ?? {});
    setFormError(result.errors ? formErrorFor(result.errors) : null);
    if (!result.data) return;
    if (paysDelivery && !delivery) {
      // First the price of delivery; they press again once they've seen it.
      if (priceFor) void quote.refetch();
      else setPricedAddress(JSON.stringify(typed));
      return;
    }
    localStorage.setItem(CONTACT_KEY, JSON.stringify(contact));
    try {
      const order = await place({
        ...result.data,
        deliveryFeeMinor: delivery?.feeMinor,
        branchId: menu.branchId,
        idempotencyKey,
      }).unwrap();
      setIdempotencyKey(crypto.randomUUID());
      setProblems(new Map());
      if (fulfillment === 'delivery' && !chosen && signedIn && saveAs !== null) {
        // Best effort: the order is placed either way.
        // Finished before leaving for the payment page, which would cut it short.
        const saving = addAddress({ ...address, label: saveAs.trim() || 'Home' })
          .unwrap()
          .catch(() => undefined);
        if (order.paymentUrl) await saving;
      }
      if (order.paymentUrl) {
        // The cart stays until it's paid, in case they come back without paying.
        startPaying(order.id);
        setLeaving(true);
        window.location.assign(order.paymentUrl);
        return;
      }
      onPlaced(order);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ORDER_INVALID') {
        const found = errorDetails<{ problems: CartProblem[] }>(error)?.problems ?? [];
        setProblems(new Map(found.flatMap((p) => (p.line === null ? [] : [[p.line, p.message]]))));
        // Something changed since the menu loaded (sold out, price, closing): show the latest.
        setIdempotencyKey(crypto.randomUUID());
        onProblem();
      }
      if (code === 'DELIVERY_FEE_CHANGED' && priceFor) void quote.refetch();
      // The restaurant stopped taking online payments, or started again.
      if (code === 'PAYMENT_UNAVAILABLE') void payment.refetch();
      // That attempt is over: the next one is a new order.
      if (code === 'PAYMENT_EXPIRED') setIdempotencyKey(crypto.randomUUID());
      if (code === 'ADDRESS_NOT_FOUND' || code === 'OUT_OF_DELIVERY_AREA') {
        setErrors({
          'deliveryAddress.line1':
            code === 'ADDRESS_NOT_FOUND' && !chosen
              ? `${errorMessage(error)} Put a pin on the map instead.`
              : errorMessage(error),
        });
        setIdempotencyKey(crypto.randomUUID());
      }
      setFormError(errorMessage(error));
    }
  }

  const err = (path: string) => errors[path];
  const setField =
    (key: Exclude<keyof typeof address, 'location'>) => (e: { target: { value: string } }) =>
      setAddress((a) => ({ ...a, [key]: e.target.value }));
  // A found address fills the street, postcode, city and country; the flat and courier notes stay.
  const fillFrom = (found: Address) =>
    setAddress((a) => ({
      ...a,
      line1: found.line1,
      postalCode: found.postalCode ?? '',
      city: found.city,
      country: found.country,
    }));

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Your order"
      description={menu.restaurantName}
      footer={
        <Button
          type="submit"
          form="checkout"
          size="lg"
          className="w-full justify-between"
          disabled={
            leaving ||
            payment.isLoading ||
            pricing ||
            !canOrder ||
            blocked ||
            lines.length === 0 ||
            placing.isLoading
          }
        >
          <span>
            {leaving
              ? 'Opening the payment page…'
              : placing.isLoading
                ? 'Placing your order…'
                : pricing
                  ? 'Working out delivery…'
                  : paysDelivery && !delivery
                    ? 'See the delivery price'
                    : payOnline
                      ? 'Continue to payment'
                      : 'Place order'}
          </span>
          <span className="tabular-nums">{formatMoney(toPay, menu.currency)}</span>
        </Button>
      }
    >
      <form id="checkout" onSubmit={onSubmit} noValidate className="grid gap-7">
        <FormError message={formError ?? (priceError ? errorMessage(priceError) : null)} />
        <section className="grid gap-3">
          <CartLines
            lines={lines}
            currency={menu.currency}
            onQuantity={onQuantity}
            problems={problems}
          />
          {lines.length > 0 && (
            <div className="grid gap-2 border-t pt-3">
              {paysDelivery && (
                <div className="flex justify-between text-sm">
                  <span>Delivery{delivery && ` (${delivery.distanceKm.toFixed(1)} km)`}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {delivery
                      ? formatMoney(delivery.feeMinor, menu.currency)
                      : pricing
                        ? '…'
                        : 'Depends on distance'}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <span>{paysDelivery && !delivery ? 'Total without delivery' : 'Total'}</span>
                <span className="tabular-nums">{formatMoney(toPay, menu.currency)}</span>
              </div>
            </div>
          )}
          {payment.data && (
            <p className="text-sm text-muted-foreground">
              {payOnline
                ? 'You pay by card on the next page. The restaurant gets your order once it’s paid.'
                : 'You pay the restaurant directly.'}
            </p>
          )}
        </section>

        <section className="grid gap-4">
          <h3 className="font-heading text-lg font-semibold">How do you want it?</h3>
          <ChoiceCards
            name="fulfillment"
            columns={2}
            value={fulfillment}
            onValueChange={setFulfillment}
            options={[
              {
                value: 'pickup',
                label: 'Pickup',
                icon: ShoppingBag,
                description: 'Collect it yourself',
              },
              { value: 'delivery', label: 'Delivery', icon: Bike, description: 'To your door' },
            ]}
          />
          {fulfillment === 'delivery' && saved.length > 0 && (
            <div role="radiogroup" aria-label="Deliver to" className="grid gap-2">
              {saved.map((a) => (
                <AddressChoice
                  key={a.id}
                  checked={choice === a.id}
                  onSelect={() => setChoice(a.id)}
                  title={a.label}
                  detail={[a.line1, a.line2, a.city].filter(Boolean).join(', ')}
                />
              ))}
              <AddressChoice
                checked={choice === 'new'}
                onSelect={() => setChoice('new')}
                title="Another address"
                detail="Type it in"
              />
            </div>
          )}
          {fulfillment === 'delivery' && !chosen && (
            <div className="grid gap-3">
              <AddressMap
                point={address.location}
                onPoint={(location) => setAddress((a) => ({ ...a, location }))}
                onAddress={fillFrom}
                streetEmpty={address.line1.trim() === ''}
                area={{
                  center: menu.location,
                  radiusKm: menu.deliveryRadiusKm,
                  label: menu.restaurantName,
                }}
              />
              <Field id="co-line1" label="Street address" error={err('deliveryAddress.line1')}>
                <Input
                  id="co-line1"
                  autoComplete="address-line1"
                  value={address.line1}
                  onChange={setField('line1')}
                  {...invalid('co-line1', err('deliveryAddress.line1'))}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="co-line2" label="Flat, floor" optional>
                  <Input
                    id="co-line2"
                    autoComplete="address-line2"
                    value={address.line2}
                    onChange={setField('line2')}
                  />
                </Field>
                <Field id="co-postcode" label="Postcode" optional>
                  <Input
                    id="co-postcode"
                    autoComplete="postal-code"
                    value={address.postalCode}
                    onChange={setField('postalCode')}
                  />
                </Field>
                <Field id="co-city" label="City" error={err('deliveryAddress.city')}>
                  <Input
                    id="co-city"
                    autoComplete="address-level2"
                    value={address.city}
                    onChange={setField('city')}
                    {...invalid('co-city', err('deliveryAddress.city'))}
                  />
                </Field>
                <Field id="co-country" label="Country" error={err('deliveryAddress.country')}>
                  <Input
                    id="co-country"
                    autoComplete="country-name"
                    value={address.country}
                    onChange={setField('country')}
                    {...invalid('co-country', err('deliveryAddress.country'))}
                  />
                </Field>
              </div>
              <Field id="co-instructions" label="For the courier" optional>
                <Input
                  id="co-instructions"
                  placeholder="Door code, landmarks"
                  value={address.instructions}
                  onChange={setField('instructions')}
                />
              </Field>
              {signedIn && (
                <div className="grid gap-2 rounded-xl bg-muted/50 p-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={saveAs !== null}
                      onChange={(e) => setSaveAs(e.target.checked ? 'Home' : null)}
                    />
                    Save this address for next time
                  </label>
                  {saveAs !== null && (
                    <Input
                      aria-label="Name this address"
                      placeholder="Home, Work…"
                      value={saveAs}
                      maxLength={40}
                      onChange={(e) => setSaveAs(e.target.value)}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="grid gap-4">
          <h3 className="font-heading text-lg font-semibold">Your details</h3>
          <Field id="co-name" label="Name" icon={User} error={err('customer.name')}>
            <Input
              id="co-name"
              autoComplete="name"
              value={contact.name}
              onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))}
              {...invalid('co-name', err('customer.name'))}
            />
          </Field>
          <Field id="co-email" label="Email" icon={Mail} error={err('customer.email')}>
            <Input
              id="co-email"
              type="email"
              autoComplete="email"
              value={contact.email}
              onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))}
              {...invalid('co-email', err('customer.email'))}
            />
          </Field>
          <Field id="co-phone" label="Phone" optional icon={Phone} error={err('customer.phone')}>
            <Input
              id="co-phone"
              type="tel"
              autoComplete="tel"
              value={contact.phone}
              onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))}
            />
          </Field>
          <Field id="co-notes" label="Notes for the kitchen" optional>
            <Textarea
              id="co-notes"
              rows={2}
              placeholder="Allergies, no onions…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </section>
      </form>
    </Sheet>
  );
}

/** Fields the checkout form highlights; anything else is spelled out above the button. */
const HIGHLIGHTED = new Set([
  'customer.name',
  'customer.email',
  'customer.phone',
  'deliveryAddress.line1',
  'deliveryAddress.city',
  'deliveryAddress.country',
]);
const formErrorFor = (errors: FieldErrors) =>
  Object.entries(errors).find(([path]) => !HIGHLIGHTED.has(path))?.[1] ??
  'Check the highlighted details.';

// Saved addresses store missing parts as null; the order body wants them left out.
const fromSaved = (a: CustomerAddress) => ({
  line1: a.line1,
  line2: a.line2 ?? undefined,
  city: a.city,
  postalCode: a.postalCode ?? undefined,
  country: a.country,
  instructions: a.instructions ?? undefined,
  ...(a.location && { location: a.location }),
});

function AddressChoice({
  checked,
  onSelect,
  title,
  detail,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        'flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors hover:border-input-hover focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
        checked && 'border-primary bg-primary/5',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-full border-2',
          checked ? 'border-primary' : 'border-input',
        )}
      >
        {checked && <span className="size-1.5 rounded-full bg-primary" />}
      </span>
      <span className="grid min-w-0">
        <span className="text-sm font-medium">{title}</span>
        <span className="truncate text-sm text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}

function Confirmation({
  order,
  branchName,
  onAgain,
}: {
  order: PlacedOrder;
  branchName: string;
  onAgain: () => void;
}) {
  const accepted = order.status === 'accepted';
  const signedIn = useSession().status === 'signed-in';
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-5 py-16 text-center">
      <CheckCircle2 className="size-14 text-success" aria-hidden />
      <div className="grid gap-2">
        <h1 className="font-heading text-3xl font-semibold">
          {accepted ? 'Your order is in the kitchen' : 'Order sent'}
        </h1>
        <p className="text-muted-foreground">
          {accepted
            ? `${branchName} has your order and is getting it ready.`
            : `${branchName} has your order and will confirm it shortly.`}
        </p>
      </div>
      <dl className="grid w-full grid-cols-2 gap-3 rounded-2xl border p-4 text-left">
        <div>
          <dt className="text-xs text-muted-foreground">Order number</dt>
          <dd className="font-heading text-2xl font-semibold tabular-nums">#{order.number}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Total</dt>
          <dd className="font-heading text-2xl font-semibold tabular-nums">
            {formatMoney(order.totalMinor, order.currency)}
          </dd>
        </div>
      </dl>
      {signedIn ? (
        <Link href={`/account/orders/${order.id}`} className={buttonVariants({ size: 'lg' })}>
          Follow your order
        </Link>
      ) : (
        <p className="text-sm text-muted-foreground">
          Quote your order number if you call the restaurant.{' '}
          <Link href="/sign-up" className="font-medium text-primary hover:underline">
            Create an account
          </Link>{' '}
          to follow your next order live.
        </p>
      )}
      <Button variant="outline" onClick={onAgain}>
        Back to the menu
      </Button>
    </main>
  );
}
