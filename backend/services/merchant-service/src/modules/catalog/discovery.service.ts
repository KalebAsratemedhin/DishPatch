import type {
  PublicRestaurant,
  RestaurantSearchResult,
  restaurantSearchQuery,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { ListedBranch } from '../organization/index.js';
import type { CatalogDeps } from './deps.js';
import { isWithin, localTime } from './schedule.js';

/** Branches looked at per search before sorting by distance (enough for a city's worth). */
const CANDIDATES = 500;
const DISHES_SHOWN = 3;

/** Great-circle distance in kilometres. */
function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * The storefront's discover page and search. A restaurant appears once its owner opts in
 * ("Show on Dishpatch") and its menu has at least one dish.
 */
export function createDiscoveryService({
  db,
  images,
  branches,
  now = () => new Date(),
}: CatalogDeps) {
  return {
    async search(query: z.output<typeof restaurantSearchQuery>): Promise<RestaurantSearchResult> {
      const text = query.q || undefined;
      const point =
        query.lat !== undefined && query.lng !== undefined
          ? { lat: query.lat, lng: query.lng }
          : null;

      const withMenu = await db.menuItem.findMany({
        where: { available: true },
        distinct: ['organizationId'],
        select: { organizationId: true },
      });
      const organizationIds = withMenu.map((row) => row.organizationId);
      if (organizationIds.length === 0) return { restaurants: [] };

      // Dishes matching the search bring their restaurants in too ("pizza" finds pizzerias).
      const matchingDishes = text
        ? await db.menuItem.findMany({
            where: {
              organizationId: { in: organizationIds },
              available: true,
              OR: [
                { name: { contains: text, mode: 'insensitive' } },
                { category: { name: { contains: text, mode: 'insensitive' } } },
              ],
            },
            select: { organizationId: true, name: true },
            orderBy: [{ category: { position: 'asc' } }, { position: 'asc' }],
          })
        : [];
      const matched = new Map<string, string[]>();
      for (const dish of matchingDishes) {
        matched.set(dish.organizationId, [...(matched.get(dish.organizationId) ?? []), dish.name]);
      }

      const listed = await branches.listed({
        organizationIds,
        text,
        alsoOrganizationIds: [...matched.keys()],
        take: CANDIDATES,
      });

      const at = now();
      const ranked = listed
        .map((branch) => ({
          branch,
          distance: point ? distanceKm(point, branch.location) : null,
          openNow: branch.active && isWithin(branch.serviceHours, localTime(at, branch.timezone)),
        }))
        .filter((r) => !query.openNow || r.openNow)
        .sort((a, b) => {
          if (a.distance !== null && b.distance !== null) return a.distance - b.distance;
          // Without a point: open ones first, then by name (the database order).
          return Number(b.openNow) - Number(a.openNow);
        })
        // One result per restaurant: its first branch in this order. Its page lists the others.
        .filter(
          (r, i, all) =>
            all.findIndex((o) => o.branch.organizationId === r.branch.organizationId) === i,
        )
        .slice(0, query.limit);

      // A few dishes per restaurant, and a photo of one for those without a picture of their own.
      const shownOrgs = ranked.map((r) => r.branch.organizationId);
      const branchCounts = await branches.counts(shownOrgs);
      const menuDishes = await db.menuItem.findMany({
        where: { organizationId: { in: shownOrgs }, available: true },
        select: { organizationId: true, name: true, imagePublicId: true },
        orderBy: [{ category: { position: 'asc' } }, { position: 'asc' }],
      });
      const firstDishes = new Map<string, string[]>();
      const photo = new Map<string, string>();
      for (const dish of menuDishes) {
        const list = firstDishes.get(dish.organizationId) ?? [];
        if (list.length < DISHES_SHOWN) firstDishes.set(dish.organizationId, [...list, dish.name]);
        if (dish.imagePublicId && !photo.has(dish.organizationId)) {
          photo.set(dish.organizationId, dish.imagePublicId);
        }
      }

      const present = (r: {
        branch: ListedBranch;
        distance: number | null;
        openNow: boolean;
      }): PublicRestaurant => {
        const { branch, distance } = r;
        const image = branch.coverPublicId ?? photo.get(branch.organizationId);
        return {
          branchId: branch.id,
          restaurantId: branch.organizationId,
          restaurantName: branch.organizationName,
          branchName: branch.name,
          branchCount: branchCounts.get(branch.organizationId) ?? 1,
          address: branch.address,
          location: branch.location,
          acceptingOrders: branch.active,
          openNow: r.openNow,
          deliveryRadiusKm: branch.deliveryRadiusKm,
          distanceKm: distance === null ? null : Math.round(distance * 10) / 10,
          deliversThere: distance === null ? null : distance <= branch.deliveryRadiusKm,
          dishes: (
            matched.get(branch.organizationId) ??
            firstDishes.get(branch.organizationId) ??
            []
          ).slice(0, DISHES_SHOWN),
          image: image ? images.urls(image) : null,
        };
      };
      return { restaurants: ranked.map(present) };
    },
  };
}

export type DiscoveryService = ReturnType<typeof createDiscoveryService>;
