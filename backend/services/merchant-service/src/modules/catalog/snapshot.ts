import type {
  MenuImage,
  ModifierGroup,
  PublicMenu,
  PublicMenuItem,
  ServiceHours,
} from '@dishpatch/contracts';
import type { Db } from '../../infra/db.js';
import type { ImageStore } from '../../infra/images.js';
import type { BranchInfo } from '../organization/index.js';
import { isWithin, localTime } from './schedule.js';
import { DEFAULT_CURRENCY, schedule, toModifierGroup } from './mappers.js';

/**
 * One branch's menu with its overrides applied: what is cached, and what carts are priced from.
 * Time-dependent facts (open now, schedules, "86'd until") are worked out when it is read.
 */
export interface BranchMenu {
  branch: BranchInfo;
  coverUrl: string | null;
  currency: string;
  version: number;
  categories: BranchMenuCategory[];
}

export interface BranchMenuCategory {
  id: string;
  name: string;
  description: string | null;
  schedule: ServiceHours | null;
  items: BranchMenuItem[];
}

export interface BranchMenuItem {
  id: string;
  name: string;
  description: string | null;
  /** The branch's price when it has one, else the catalog's. */
  priceMinor: number;
  prepTimeMinutes: number;
  image: MenuImage | null;
  schedule: ServiceHours | null;
  /** False when taken off here or everywhere. */
  available: boolean;
  /** When a branch's "off" ends by itself (ISO); null while available or off until put back. */
  unavailableUntil: string | null;
  modifierGroups: ModifierGroup[];
}

/** Reads a branch's menu from the database; hidden items are left out. */
export async function loadBranchMenu(
  db: Db,
  images: ImageStore,
  branch: BranchInfo,
): Promise<BranchMenu> {
  const organizationId = branch.organizationId;
  const [catalog, categories, items, states] = await Promise.all([
    db.catalog.findUnique({ where: { organizationId } }),
    db.menuCategory.findMany({ where: { organizationId }, orderBy: { position: 'asc' } }),
    db.menuItem.findMany({
      where: { organizationId },
      orderBy: { position: 'asc' },
      include: {
        modifierGroups: {
          orderBy: { position: 'asc' },
          include: { group: { include: { options: { orderBy: { position: 'asc' } } } } },
        },
      },
    }),
    db.branchItemState.findMany({ where: { branchId: branch.id } }),
  ]);
  const stateOf = new Map(states.map((state) => [state.itemId, state]));

  return {
    branch,
    coverUrl: branch.coverPublicId ? images.wideUrl(branch.coverPublicId) : null,
    currency: catalog?.currency ?? DEFAULT_CURRENCY,
    version: catalog?.version ?? 0,
    categories: categories.map((category) => ({
      id: category.id,
      name: category.name,
      description: category.description,
      schedule: schedule(category.schedule),
      items: items
        .filter((item) => item.categoryId === category.id && !stateOf.get(item.id)?.hidden)
        .map((item): BranchMenuItem => {
          const state = stateOf.get(item.id);
          const offHere = state ? !state.available : false;
          return {
            id: item.id,
            name: item.name,
            description: item.description,
            priceMinor: state?.priceMinor ?? item.priceMinor,
            prepTimeMinutes: item.prepTimeMinutes,
            image: item.imagePublicId ? images.urls(item.imagePublicId) : null,
            schedule: schedule(item.schedule),
            available: item.available && !offHere,
            unavailableUntil:
              item.available && offHere ? (state?.unavailableUntil?.toISOString() ?? null) : null,
            modifierGroups: item.modifierGroups.map((link) => toModifierGroup(link.group)),
          };
        }),
    })),
  };
}

/** Taken off and not yet back (an "until" time that has passed puts the item back). */
export const isSoldOut = (item: BranchMenuItem, at: Date) =>
  !item.available && (item.unavailableUntil === null || new Date(item.unavailableUntil) > at);

/** The menu as customers see it at `at`. Empty categories are left out. */
export function presentMenu(menu: BranchMenu, at: Date, branches: BranchInfo[]): PublicMenu {
  const now = localTime(at, menu.branch.timezone);
  return {
    branchId: menu.branch.id,
    branchName: menu.branch.name,
    restaurantId: menu.branch.organizationId,
    restaurantName: menu.branch.organizationName,
    address: menu.branch.address,
    location: menu.branch.location,
    deliveryRadiusKm: menu.branch.deliveryRadiusKm,
    phone: menu.branch.phone,
    coverUrl: menu.coverUrl,
    timezone: menu.branch.timezone,
    acceptingOrders: menu.branch.active,
    openNow: menu.branch.active && isWithin(menu.branch.serviceHours, now),
    currency: menu.currency,
    version: menu.version,
    branches: branches.map((branch) => ({
      branchId: branch.id,
      name: branch.name,
      address: branch.address,
      acceptingOrders: branch.active,
      openNow: branch.active && isWithin(branch.serviceHours, localTime(at, branch.timezone)),
    })),
    categories: menu.categories
      .filter((category) => category.items.length > 0)
      .map((category) => {
        const categoryNow = !category.schedule || isWithin(category.schedule, now);
        return {
          id: category.id,
          name: category.name,
          description: category.description,
          schedule: category.schedule,
          availableNow: categoryNow,
          items: category.items.map((item): PublicMenuItem => {
            const soldOut = isSoldOut(item, at);
            const notNow =
              !categoryNow || (item.schedule !== null && !isWithin(item.schedule, now));
            return {
              id: item.id,
              name: item.name,
              description: item.description,
              priceMinor: item.priceMinor,
              prepTimeMinutes: item.prepTimeMinutes,
              image: item.image,
              availableNow: !soldOut && !notNow,
              unavailableReason: soldOut ? 'sold_out' : notNow ? 'not_now' : null,
              schedule: item.schedule,
              modifierGroups: item.modifierGroups,
            };
          }),
        };
      }),
  };
}
