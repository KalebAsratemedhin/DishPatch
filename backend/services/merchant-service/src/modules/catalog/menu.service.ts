import { NotFoundError } from '@dishpatch/common';
import type {
  CartProblem,
  CartValidation,
  cartBody,
  PricedCartLine,
  PublicMenu,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { CatalogDeps } from './deps.js';
import { isWithin, localTime } from './schedule.js';
import { isSoldOut, loadBranchMenu, presentMenu, type BranchMenu } from './snapshot.js';

/** Menus as customer channels see them, and cart checks for order-service. */
export function createMenuService({
  db,
  images,
  branches,
  menuCache,
  now = () => new Date(),
}: CatalogDeps) {
  async function fresh(branchId: string): Promise<BranchMenu | null> {
    const branch = await branches.find(branchId);
    return branch ? loadBranchMenu(db, images, branch) : null;
  }

  return {
    /** Cache-aside: cached per branch until the next write touching it. */
    async publicMenu(branchId: string): Promise<PublicMenu> {
      // Redis failures count as misses (cacheAside), so this falls back to the database.
      const menu = await menuCache.read(branchId, () => fresh(branchId));
      if (!menu) throw new NotFoundError('Branch not found');
      // Read fresh: another branch's change doesn't drop this one's cached menu.
      const all = await branches.ofListed(menu.branch.organizationId);
      return presentMenu(menu, now(), all.length > 0 ? all : [menu.branch]);
    },

    /**
     * Prices a cart from the live menu (read from the database, never the cache) and lists every
     * reason it can't be ordered. Callers order only when `valid`.
     */
    async validateCart(input: z.output<typeof cartBody>): Promise<CartValidation> {
      const menu = await fresh(input.branchId);
      if (!menu) throw new NotFoundError('Branch not found');
      const at = input.at ? new Date(input.at) : now();
      const local = localTime(at, menu.branch.timezone);
      const problems: CartProblem[] = [];

      if (!menu.branch.active) {
        problems.push({
          line: null,
          code: 'BRANCH_PAUSED',
          message: 'This branch isn’t taking orders',
        });
      } else if (!isWithin(menu.branch.serviceHours, local)) {
        problems.push({ line: null, code: 'BRANCH_CLOSED', message: 'This branch is closed then' });
      }

      const items = new Map(
        menu.categories.flatMap((category) =>
          category.items.map((item) => [item.id, { item, category }] as const),
        ),
      );
      const lines: PricedCartLine[] = [];
      let prepTimeMinutes = 0;

      for (const [index, line] of input.items.entries()) {
        const found = items.get(line.itemId);
        if (!found) {
          problems.push({
            line: index,
            code: 'ITEM_NOT_FOUND',
            message: 'This item isn’t on the menu',
          });
          continue;
        }
        const { item, category } = found;
        if (isSoldOut(item, at)) {
          problems.push({
            line: index,
            code: 'ITEM_SOLD_OUT',
            message: `${item.name} is sold out`,
          });
        } else if (
          (category.schedule && !isWithin(category.schedule, local)) ||
          (item.schedule && !isWithin(item.schedule, local))
        ) {
          problems.push({
            line: index,
            code: 'ITEM_NOT_NOW',
            message: `${item.name} isn’t served at this time`,
          });
        }

        const chosen: PricedCartLine['options'] = [];
        const optionIds = new Set(line.optionIds);
        for (const optionId of optionIds) {
          const group = item.modifierGroups.find((g) => g.options.some((o) => o.id === optionId));
          const option = group?.options.find((o) => o.id === optionId);
          if (!group || !option) {
            problems.push({ line: index, code: 'OPTION_NOT_FOUND', message: 'Unknown option' });
            continue;
          }
          if (!option.available) {
            problems.push({
              line: index,
              code: 'OPTION_UNAVAILABLE',
              message: `${option.name} is unavailable`,
            });
          }
          chosen.push({
            id: option.id,
            groupName: group.name,
            name: option.name,
            priceDeltaMinor: option.priceDeltaMinor,
          });
        }
        for (const group of item.modifierGroups) {
          const count = group.options.filter((o) => optionIds.has(o.id)).length;
          if (count < group.minSelect) {
            problems.push({
              line: index,
              code: 'OPTIONS_TOO_FEW',
              message: `Choose at least ${group.minSelect} for ${group.name}`,
            });
          } else if (count > group.maxSelect) {
            problems.push({
              line: index,
              code: 'OPTIONS_TOO_MANY',
              message: `Choose at most ${group.maxSelect} for ${group.name}`,
            });
          }
        }

        const unitPriceMinor =
          item.priceMinor + chosen.reduce((sum, option) => sum + option.priceDeltaMinor, 0);
        lines.push({
          itemId: item.id,
          name: item.name,
          quantity: line.quantity,
          unitPriceMinor,
          options: chosen,
          lineTotalMinor: unitPriceMinor * line.quantity,
        });
        prepTimeMinutes = Math.max(prepTimeMinutes, item.prepTimeMinutes);
      }

      return {
        organizationId: menu.branch.organizationId,
        valid: problems.length === 0,
        problems,
        currency: menu.currency,
        lines,
        subtotalMinor: lines.reduce((sum, line) => sum + line.lineTotalMinor, 0),
        prepTimeMinutes,
        menuVersion: menu.version,
      };
    },
  };
}

export type MenuService = ReturnType<typeof createMenuService>;
