import { z } from 'zod';
import { serviceHoursSchema, type GeoPoint, type ServiceHours } from './organization.js';

/**
 * Menus: one catalog per organization (categories, items, reusable modifier groups), with
 * per-branch overrides (availability, hidden, price). Prices are integers in the currency's minor
 * unit (cents, pence…).
 */

/** An ISO 4217 code, e.g. USD, EUR, ETB. */
export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code');

const money = z.number().int('Use whole minor units').min(0).max(100_000_000);
const name = (max: number, message: string) => z.string().trim().min(1, message).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value ? value : null))
    .nullish();

/** When something is offered (local to the branch); null means whenever the branch is open. */
export const menuScheduleSchema = serviceHoursSchema.nullable();

export const catalogSettingsBody = z.object({ currency: currencySchema });
export type CatalogSettingsBody = z.input<typeof catalogSettingsBody>;

export const categoryBody = z.object({
  name: name(80, 'Name the category'),
  description: optionalText(300),
  schedule: menuScheduleSchema.default(null),
});
export type CategoryBody = z.input<typeof categoryBody>;
export const updateCategoryBody = categoryBody.partial();
export type UpdateCategoryBody = z.input<typeof updateCategoryBody>;

export const modifierOptionBody = z.object({
  /** Keep to update an existing option; leave out to add one. */
  id: z.uuid().optional(),
  name: name(80, 'Name the option'),
  priceDeltaMinor: money.default(0),
  available: z.boolean().default(true),
});

export const modifierGroupBody = z
  .object({
    name: name(80, 'Name the group, e.g. Size'),
    minSelect: z.number().int().min(0).max(20).default(0),
    maxSelect: z.number().int().min(1).max(20).default(1),
    options: z.array(modifierOptionBody).min(1, 'Add at least one option').max(30),
  })
  .refine((g) => g.minSelect <= g.maxSelect, {
    message: 'The minimum can’t be more than the maximum',
    path: ['minSelect'],
  })
  .refine((g) => g.minSelect <= g.options.length, {
    message: 'Add enough options to meet the minimum',
    path: ['minSelect'],
  });
export type ModifierGroupBody = z.input<typeof modifierGroupBody>;

export const itemBody = z.object({
  categoryId: z.uuid(),
  name: name(120, 'Name the item'),
  description: optionalText(500),
  priceMinor: money,
  prepTimeMinutes: z.number().int().min(0).max(240).default(10),
  available: z.boolean().default(true),
  schedule: menuScheduleSchema.default(null),
  modifierGroupIds: z.array(z.uuid()).max(20).default([]),
  /** A Cloudinary public id from an upload signed by /catalog/images/signature; null removes it. */
  imagePublicId: z.string().min(1).max(255).nullable().default(null),
});
export type ItemBody = z.input<typeof itemBody>;
export const updateItemBody = itemBody.partial();
export type UpdateItemBody = z.input<typeof updateItemBody>;

export const reorderBody = z.object({ ids: z.array(z.uuid()).min(1).max(500) });
export type ReorderBody = z.input<typeof reorderBody>;

export const bulkPriceBody = z.object({
  prices: z
    .array(z.object({ itemId: z.uuid(), priceMinor: money }))
    .min(1)
    .max(500),
});
export type BulkPriceBody = z.input<typeof bulkPriceBody>;

/** The 86 board: take an item off (for now, or until the branch's day ends) or put it back. */
export const branchAvailabilityBody = z.object({
  available: z.boolean(),
  until: z.enum(['end_of_day']).nullable().default(null),
});
export type BranchAvailabilityBody = z.input<typeof branchAvailabilityBody>;

/** A branch's own take on an item: hide it there, or charge a different price (null: inherit). */
export const branchOverrideBody = z.object({
  hidden: z.boolean().optional(),
  priceMinor: money.nullable().optional(),
});
export type BranchOverrideBody = z.input<typeof branchOverrideBody>;

export const cartBody = z.object({
  branchId: z.uuid(),
  items: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: z.number().int().min(1).max(50),
        optionIds: z.array(z.uuid()).max(40).default([]),
      }),
    )
    .min(1)
    .max(100),
  /** Price and check the cart as of this time (default: now), e.g. for scheduled orders. */
  at: z.iso.datetime().optional(),
});
export type CartBody = z.input<typeof cartBody>;

// ---------------------------------------------------------------------------------- responses

export interface MenuImage {
  publicId: string;
  /** 800×600, cropped to fill. */
  url: string;
  /** 160×160, cropped to fill. */
  thumbUrl: string;
}

export interface MenuCategory {
  id: string;
  name: string;
  description: string | null;
  position: number;
  schedule: ServiceHours | null;
}

export interface ModifierOption {
  id: string;
  name: string;
  priceDeltaMinor: number;
  available: boolean;
}

export interface ModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: ModifierOption[];
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceMinor: number;
  prepTimeMinutes: number;
  /** Organization-wide switch; branches can also take it off for themselves. */
  available: boolean;
  schedule: ServiceHours | null;
  modifierGroupIds: string[];
  image: MenuImage | null;
  position: number;
  updatedAt: string;
}

/** The whole catalog, as the menu editor sees it. */
export interface Catalog {
  currency: string;
  version: number;
  categories: MenuCategory[];
  items: MenuItem[];
  modifierGroups: ModifierGroup[];
  /** Whether image upload is configured (Cloudinary). */
  imagesEnabled: boolean;
}

/** One item's state at one branch. Items without a row use the catalog as is. */
export interface BranchItemState {
  itemId: string;
  available: boolean;
  /** Set when taken off until a time (e.g. the end of the day); null: until turned back on. */
  unavailableUntil: string | null;
  hidden: boolean;
  /** Null: the catalog price. */
  priceMinor: number | null;
}

/** What the browser needs to upload one image to Cloudinary directly. */
export interface ImageUploadSignature {
  uploadUrl: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
}

export type UnavailableReason = 'sold_out' | 'not_now';

export interface PublicMenuItem {
  id: string;
  name: string;
  description: string | null;
  priceMinor: number;
  prepTimeMinutes: number;
  image: MenuImage | null;
  availableNow: boolean;
  /** Why it can't be ordered now: sold out (86'd), or outside its schedule. */
  unavailableReason: UnavailableReason | null;
  schedule: ServiceHours | null;
  modifierGroups: ModifierGroup[];
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  description: string | null;
  schedule: ServiceHours | null;
  availableNow: boolean;
  items: PublicMenuItem[];
}

/** One of a restaurant's branches, to choose between on its page. */
export interface PublicBranch {
  branchId: string;
  name: string;
  address: { line1: string; city: string; postalCode: string | null; country: string };
  acceptingOrders: boolean;
  openNow: boolean;
}

/** A branch's menu as customer channels see it (no sign-in needed). */
export interface PublicMenu {
  branchId: string;
  branchName: string;
  restaurantId: string;
  restaurantName: string;
  address: { line1: string; city: string; postalCode: string | null; country: string };
  /** Where the branch is, and how far it delivers (checkout's map shows the area). */
  location: GeoPoint;
  deliveryRadiusKm: number;
  phone: string | null;
  /** The restaurant's picture, wide (1600×900); null when it has none. */
  coverUrl: string | null;
  timezone: string;
  /** Taking orders at all (not paused). */
  acceptingOrders: boolean;
  openNow: boolean;
  currency: string;
  version: number;
  categories: PublicMenuCategory[];
  /** Every branch of the restaurant by name, this one included; only this one while unlisted. */
  branches: PublicBranch[];
}

export type CartProblemCode =
  | 'BRANCH_PAUSED'
  | 'BRANCH_CLOSED'
  | 'ITEM_NOT_FOUND'
  | 'ITEM_SOLD_OUT'
  | 'ITEM_NOT_NOW'
  | 'OPTION_NOT_FOUND'
  | 'OPTION_UNAVAILABLE'
  | 'OPTIONS_TOO_FEW'
  | 'OPTIONS_TOO_MANY';

export interface CartProblem {
  /** Index of the cart line, or null for the whole cart. */
  line: number | null;
  code: CartProblemCode;
  message: string;
}

export interface PricedCartLine {
  itemId: string;
  name: string;
  quantity: number;
  unitPriceMinor: number;
  options: { id: string; groupName: string; name: string; priceDeltaMinor: number }[];
  lineTotalMinor: number;
}

/** order-service's view of a cart: priced from the live menu, with every problem listed. */
export interface CartValidation {
  /** The branch's organization (callers check it against their tenant). */
  organizationId: string;
  valid: boolean;
  problems: CartProblem[];
  currency: string;
  lines: PricedCartLine[];
  subtotalMinor: number;
  /** The longest prep time among the items. */
  prepTimeMinutes: number;
  menuVersion: number;
}

/** Finding listed restaurants (public): by name, dish, street or city, and/or near a point. */
export const restaurantSearchQuery = z
  .object({
    q: z.string().trim().max(100).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    /** Only places open right now. */
    openNow: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    limit: z.coerce.number().int().min(1).max(50).default(30),
  })
  .refine((query) => (query.lat === undefined) === (query.lng === undefined), {
    message: 'Give both lat and lng',
    path: ['lat'],
  });
export type RestaurantSearchQuery = z.input<typeof restaurantSearchQuery>;

/** One branch of a listed restaurant, as discovery shows it. */
export interface PublicRestaurant {
  /** The branch that suits the search best: the nearest, or else one that is open. */
  branchId: string;
  /** The organization: ratings and reviews are per restaurant. */
  restaurantId: string;
  /** The organization's name (the brand). */
  restaurantName: string;
  branchName: string;
  /** How many branches the restaurant has in all; its page lists them. */
  branchCount: number;
  address: { line1: string; city: string; postalCode: string | null; country: string };
  location: { lat: number; lng: number };
  /** Taking orders at all (not paused). */
  acceptingOrders: boolean;
  openNow: boolean;
  deliveryRadiusKm: number;
  /** From the searched point; null without one. */
  distanceKm: number | null;
  /** Whether the searched point is inside the delivery area; null without one. */
  deliversThere: boolean | null;
  /** A few dishes: the ones that matched the search, otherwise the first on the menu. */
  dishes: string[];
  /** The restaurant's picture, otherwise a dish from its menu. */
  image: MenuImage | null;
}

export interface RestaurantSearchResult {
  restaurants: PublicRestaurant[];
}
