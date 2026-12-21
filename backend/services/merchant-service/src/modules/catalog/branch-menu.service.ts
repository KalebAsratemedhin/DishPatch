import { canAccessBranch, ForbiddenError, NotFoundError, type Tenant } from '@dishpatch/common';
import {
  createEvent,
  itemAvailabilityChanged,
  itemPriceChanged,
  type branchAvailabilityBody,
  type BranchItemState,
  type branchOverrideBody,
  type EventEnvelope,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import { addToOutbox } from '../../infra/events.js';
import type { BranchInfo } from '../organization/index.js';
import type { CatalogDeps } from './deps.js';
import { DEFAULT_CURRENCY, toBranchItemState } from './mappers.js';
import { endOfLocalDay } from './schedule.js';
import { eventMeta, forgetMenus, nextVersion } from './shared.js';

/** One branch's take on the shared catalog: the 86 board, hidden items, branch prices. */
export function createBranchMenuService(deps: CatalogDeps) {
  const { db, events, branches, now = () => new Date() } = deps;
  const forget = forgetMenus(deps);

  /** Same rules as branches: other organizations' are "not found", other branches forbidden. */
  async function loadBranch(tenant: Tenant, branchId: string): Promise<BranchInfo> {
    const branch = await branches.find(branchId);
    if (!branch || branch.organizationId !== tenant.organization.id) {
      throw new NotFoundError('Branch not found');
    }
    if (!canAccessBranch(tenant, branch.id)) {
      throw new ForbiddenError('You can only manage your own branch');
    }
    return branch;
  }

  async function loadItem(tenant: Tenant, itemId: string) {
    const item = await db.menuItem.findFirst({
      where: { id: itemId, organizationId: tenant.organization.id },
    });
    if (!item) throw new NotFoundError('Item not found');
    return item;
  }

  return {
    /** Items with a state at this branch (the rest follow the catalog). */
    async states(tenant: Tenant, branchId: string): Promise<BranchItemState[]> {
      const branch = await loadBranch(tenant, branchId);
      const rows = await db.branchItemState.findMany({ where: { branchId: branch.id } });
      const at = now();
      return rows.map((row) => toBranchItemState(row, at));
    },

    /** Takes an item off at this branch (until put back, or until the end of its day). */
    async setAvailability(
      tenant: Tenant,
      branchId: string,
      itemId: string,
      input: z.output<typeof branchAvailabilityBody>,
    ): Promise<BranchItemState> {
      const branch = await loadBranch(tenant, branchId);
      const item = await loadItem(tenant, itemId);
      const at = now();
      const unavailableUntil =
        !input.available && input.until === 'end_of_day'
          ? endOfLocalDay(at, branch.timezone)
          : null;

      const state = await db.$transaction(async (tx) => {
        const saved = await tx.branchItemState.upsert({
          where: { branchId_itemId: { branchId: branch.id, itemId: item.id } },
          create: {
            branchId: branch.id,
            itemId: item.id,
            organizationId: branch.organizationId,
            available: input.available,
            unavailableUntil,
          },
          update: { available: input.available, unavailableUntil },
        });
        await nextVersion(tx, branch.organizationId);
        await addToOutbox(tx, [
          createEvent(
            itemAvailabilityChanged,
            {
              organizationId: branch.organizationId,
              branchId: branch.id,
              itemId: item.id,
              available: input.available,
              unavailableUntil: unavailableUntil?.toISOString() ?? null,
            },
            eventMeta(branch.organizationId),
          ),
        ]);
        return saved;
      });
      events.notify();
      await forget.branch(branch.id);
      return toBranchItemState(state, at);
    },

    /** Hides an item at this branch, or gives it a branch price (null: the catalog price). */
    async setOverride(
      tenant: Tenant,
      branchId: string,
      itemId: string,
      input: z.output<typeof branchOverrideBody>,
    ): Promise<BranchItemState> {
      const branch = await loadBranch(tenant, branchId);
      const item = await loadItem(tenant, itemId);

      const state = await db.$transaction(async (tx) => {
        const before = await tx.branchItemState.findUnique({
          where: { branchId_itemId: { branchId: branch.id, itemId: item.id } },
        });
        const saved = await tx.branchItemState.upsert({
          where: { branchId_itemId: { branchId: branch.id, itemId: item.id } },
          create: {
            branchId: branch.id,
            itemId: item.id,
            organizationId: branch.organizationId,
            hidden: input.hidden ?? false,
            priceMinor: input.priceMinor ?? null,
          },
          update: { hidden: input.hidden, priceMinor: input.priceMinor },
        });
        const catalog = await nextVersion(tx, branch.organizationId);
        const emitted: EventEnvelope[] = [];
        const previous = before?.priceMinor ?? null;
        if (saved.priceMinor !== previous) {
          emitted.push(
            createEvent(
              itemPriceChanged,
              {
                organizationId: branch.organizationId,
                branchId: branch.id,
                itemId: item.id,
                currency: catalog.currency ?? DEFAULT_CURRENCY,
                priceMinor: saved.priceMinor,
                previousPriceMinor: previous,
              },
              eventMeta(branch.organizationId),
            ),
          );
        }
        if (emitted.length > 0) await addToOutbox(tx, emitted);
        return saved;
      });
      events.notify();
      await forget.branch(branch.id);
      return toBranchItemState(state, now());
    },
  };
}

export type BranchMenuService = ReturnType<typeof createBranchMenuService>;
