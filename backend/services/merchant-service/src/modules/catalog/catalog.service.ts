import { AppError, ConflictError, NotFoundError, type Tenant } from '@dishpatch/common';
import {
  createEvent,
  itemAvailabilityChanged,
  itemPriceChanged,
  menuPublished,
  type bulkPriceBody,
  type Catalog,
  type catalogSettingsBody,
  type categoryBody,
  type EventEnvelope,
  type ImageUploadSignature,
  type itemBody,
  type MenuCategory,
  type MenuItem,
  type ModifierGroup,
  type modifierGroupBody,
  type updateCategoryBody,
  type updateItemBody,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import type { CatalogDeps } from './deps.js';
import { DEFAULT_CURRENCY, toCategory, toItem, toModifierGroup } from './mappers.js';
import { imageFolder } from '../../infra/images.js';
import { eventMeta, forgetMenus, nextVersion, type Tx } from './shared.js';

type CategoryInput = z.output<typeof categoryBody>;
type UpdateCategoryInput = z.output<typeof updateCategoryBody>;
type ItemInput = z.output<typeof itemBody>;
type UpdateItemInput = z.output<typeof updateItemBody>;
type ModifierGroupInput = z.output<typeof modifierGroupBody>;

class InvalidReferenceError extends AppError {
  constructor(message: string) {
    super(422, 'INVALID_REFERENCE', message);
  }
}

/** JSON column value for a schedule (SQL NULL for "no schedule"). */
const scheduleValue = (value: unknown) =>
  value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue);

const itemInclude = { modifierGroups: true } as const;
const groupInclude = { options: true } as const;

/**
 * The organization's catalog, as owners edit it. Every write commits with its events, moves the
 * catalog to a new version, and drops the cached menus of every branch.
 */
export function createCatalogService(deps: CatalogDeps) {
  const { db, events, images, billing } = deps;
  const forget = forgetMenus(deps);

  /**
   * Runs a catalog change in one transaction with a version bump and its events. `extra` adds
   * events (price or availability changes); menu.published is added unless `publish` is false.
   */
  async function commit<T>(
    tenant: Tenant,
    change: (tx: Tx) => Promise<{ result: T; events?: EventEnvelope[] }>,
    { publish = true }: { publish?: boolean } = {},
  ): Promise<T> {
    const organizationId = tenant.organization.id;
    const result = await db.$transaction(async (tx) => {
      const outcome = await change(tx);
      const catalog = await nextVersion(tx, organizationId);
      const emitted = [...(outcome.events ?? [])];
      if (publish) {
        emitted.push(
          createEvent(
            menuPublished,
            { organizationId, version: catalog.version, currency: catalog.currency },
            eventMeta(organizationId),
          ),
        );
      }
      if (emitted.length > 0) await addToOutbox(tx, emitted);
      return outcome.result;
    });
    events.notify();
    await forget.organization(organizationId);
    return result;
  }

  async function currencyOf(tx: Tx, organizationId: string) {
    const catalog = await tx.catalog.findUnique({ where: { organizationId } });
    return catalog?.currency ?? DEFAULT_CURRENCY;
  }

  async function loadCategory(tx: Tx, tenant: Tenant, id: string) {
    const category = await tx.menuCategory.findFirst({
      where: { id, organizationId: tenant.organization.id },
    });
    if (!category) throw new NotFoundError('Category not found');
    return category;
  }

  async function loadItem(tx: Tx, tenant: Tenant, id: string) {
    const item = await tx.menuItem.findFirst({
      where: { id, organizationId: tenant.organization.id },
      include: itemInclude,
    });
    if (!item) throw new NotFoundError('Item not found');
    return item;
  }

  async function checkGroups(tx: Tx, tenant: Tenant, ids: string[]) {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return unique;
    const found = await tx.modifierGroup.count({
      where: { id: { in: unique }, organizationId: tenant.organization.id },
    });
    if (found !== unique.length) throw new InvalidReferenceError('Unknown modifier group');
    return unique;
  }

  function checkImage(tenant: Tenant, publicId: string | null | undefined) {
    if (publicId && !publicId.startsWith(`${imageFolder(tenant.organization.id)}/`)) {
      throw new InvalidReferenceError('Upload the image through Dishpatch first');
    }
  }

  async function nextPosition(tx: Tx, where: { categoryId: string } | { organizationId: string }) {
    const last =
      'categoryId' in where
        ? await tx.menuItem.aggregate({ where, _max: { position: true } })
        : await tx.menuCategory.aggregate({ where, _max: { position: true } });
    return (last._max.position ?? -1) + 1;
  }

  /** `ids` must be exactly the current set, in the new order. */
  function checkSameSet(current: string[], ids: string[]) {
    const wanted = new Set(ids);
    if (wanted.size !== ids.length || wanted.size !== current.length) {
      throw new AppError(422, 'ORDER_MISMATCH', 'Send every id exactly once');
    }
    if (current.some((id) => !wanted.has(id))) {
      throw new AppError(422, 'ORDER_MISMATCH', 'Send every id exactly once');
    }
  }

  const priceEvent = (
    tenant: Tenant,
    itemId: string,
    currency: string,
    priceMinor: number,
    previousPriceMinor: number,
  ) =>
    createEvent(
      itemPriceChanged,
      {
        organizationId: tenant.organization.id,
        branchId: null,
        itemId,
        currency,
        priceMinor,
        previousPriceMinor,
      },
      eventMeta(tenant.organization.id),
    );

  return {
    async get(tenant: Tenant): Promise<Catalog> {
      const organizationId = tenant.organization.id;
      const [catalog, categories, items, groups] = await Promise.all([
        db.catalog.findUnique({ where: { organizationId } }),
        db.menuCategory.findMany({ where: { organizationId }, orderBy: { position: 'asc' } }),
        db.menuItem.findMany({
          where: { organizationId },
          include: itemInclude,
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        }),
        db.modifierGroup.findMany({
          where: { organizationId },
          include: groupInclude,
          orderBy: { createdAt: 'asc' },
        }),
      ]);
      return {
        currency: catalog?.currency ?? DEFAULT_CURRENCY,
        version: catalog?.version ?? 0,
        categories: categories.map(toCategory),
        items: items.map((item) => toItem(item, images)),
        modifierGroups: groups.map(toModifierGroup),
        imagesEnabled: images.enabled,
      };
    },

    async setSettings(
      tenant: Tenant,
      input: z.output<typeof catalogSettingsBody>,
    ): Promise<Catalog> {
      const organizationId = tenant.organization.id;
      await commit(tenant, async (tx) => {
        await tx.catalog.upsert({
          where: { organizationId },
          create: { organizationId, currency: input.currency },
          update: { currency: input.currency },
        });
        return { result: undefined };
      });
      return this.get(tenant);
    },

    // ----------------------------------------------------------------------------- categories

    async createCategory(tenant: Tenant, input: CategoryInput): Promise<MenuCategory> {
      const organizationId = tenant.organization.id;
      return commit(tenant, async (tx) => {
        const category = await tx.menuCategory.create({
          data: {
            organizationId,
            name: input.name,
            description: input.description ?? null,
            schedule: scheduleValue(input.schedule),
            position: await nextPosition(tx, { organizationId }),
          },
        });
        return { result: toCategory(category) };
      });
    },

    async updateCategory(
      tenant: Tenant,
      id: string,
      input: UpdateCategoryInput,
    ): Promise<MenuCategory> {
      return commit(tenant, async (tx) => {
        await loadCategory(tx, tenant, id);
        const category = await tx.menuCategory.update({
          where: { id },
          data: {
            name: input.name,
            description: input.description === undefined ? undefined : input.description,
            schedule: input.schedule === undefined ? undefined : scheduleValue(input.schedule),
          },
        });
        return { result: toCategory(category) };
      });
    },

    /** Only empty categories can go (move or delete their items first). */
    async deleteCategory(tenant: Tenant, id: string): Promise<void> {
      await commit(tenant, async (tx) => {
        await loadCategory(tx, tenant, id);
        if ((await tx.menuItem.count({ where: { categoryId: id } })) > 0) {
          throw new ConflictError('Move or delete this category’s items first');
        }
        await tx.menuCategory.delete({ where: { id } });
        return { result: undefined };
      });
    },

    async reorderCategories(tenant: Tenant, ids: string[]): Promise<MenuCategory[]> {
      const organizationId = tenant.organization.id;
      return commit(tenant, async (tx) => {
        const current = await tx.menuCategory.findMany({
          where: { organizationId },
          select: { id: true },
        });
        checkSameSet(
          current.map((c) => c.id),
          ids,
        );
        for (const [position, id] of ids.entries()) {
          await tx.menuCategory.update({ where: { id }, data: { position } });
        }
        const categories = await tx.menuCategory.findMany({
          where: { organizationId },
          orderBy: { position: 'asc' },
        });
        return { result: categories.map(toCategory) };
      });
    },

    // ---------------------------------------------------------------------------------- items

    async createItem(tenant: Tenant, input: ItemInput): Promise<MenuItem> {
      checkImage(tenant, input.imagePublicId);
      return commit(tenant, async (tx) => {
        await loadCategory(tx, tenant, input.categoryId);
        const groupIds = await checkGroups(tx, tenant, input.modifierGroupIds);
        const organizationId = tenant.organization.id;
        await billing.assertRoomFor(tx, organizationId, 'menuItems', () =>
          tx.menuItem.count({ where: { organizationId } }),
        );
        const item = await tx.menuItem.create({
          data: {
            organizationId: tenant.organization.id,
            categoryId: input.categoryId,
            name: input.name,
            description: input.description ?? null,
            priceMinor: input.priceMinor,
            prepTimeMinutes: input.prepTimeMinutes,
            available: input.available,
            schedule: scheduleValue(input.schedule),
            imagePublicId: input.imagePublicId,
            position: await nextPosition(tx, { categoryId: input.categoryId }),
            modifierGroups: {
              create: groupIds.map((groupId, position) => ({ groupId, position })),
            },
          },
          include: itemInclude,
        });
        return { result: toItem(item, images) };
      });
    },

    async updateItem(tenant: Tenant, id: string, input: UpdateItemInput): Promise<MenuItem> {
      checkImage(tenant, input.imagePublicId);
      return commit(tenant, async (tx) => {
        const before = await loadItem(tx, tenant, id);
        const moving = input.categoryId !== undefined && input.categoryId !== before.categoryId;
        if (moving) await loadCategory(tx, tenant, input.categoryId!);

        if (input.modifierGroupIds !== undefined) {
          const groupIds = await checkGroups(tx, tenant, input.modifierGroupIds);
          await tx.itemModifierGroup.deleteMany({ where: { itemId: id } });
          await tx.itemModifierGroup.createMany({
            data: groupIds.map((groupId, position) => ({ itemId: id, groupId, position })),
          });
        }

        const item = await tx.menuItem.update({
          where: { id },
          data: {
            categoryId: input.categoryId,
            name: input.name,
            description: input.description === undefined ? undefined : input.description,
            priceMinor: input.priceMinor,
            prepTimeMinutes: input.prepTimeMinutes,
            available: input.available,
            schedule: input.schedule === undefined ? undefined : scheduleValue(input.schedule),
            imagePublicId: input.imagePublicId,
            ...(moving && {
              position: await nextPosition(tx, { categoryId: input.categoryId! }),
            }),
          },
          include: itemInclude,
        });

        const emitted: EventEnvelope[] = [];
        if (item.priceMinor !== before.priceMinor) {
          const currency = await currencyOf(tx, tenant.organization.id);
          emitted.push(priceEvent(tenant, id, currency, item.priceMinor, before.priceMinor));
        }
        if (item.available !== before.available) {
          emitted.push(
            createEvent(
              itemAvailabilityChanged,
              {
                organizationId: tenant.organization.id,
                branchId: null,
                itemId: id,
                available: item.available,
                unavailableUntil: null,
              },
              eventMeta(tenant.organization.id),
            ),
          );
        }
        return { result: toItem(item, images), events: emitted };
      });
    },

    async deleteItem(tenant: Tenant, id: string): Promise<void> {
      await commit(tenant, async (tx) => {
        await loadItem(tx, tenant, id);
        await tx.menuItem.delete({ where: { id } });
        return { result: undefined };
      });
    },

    /** Reorders one category's items. */
    async reorderItems(tenant: Tenant, categoryId: string, ids: string[]): Promise<MenuItem[]> {
      return commit(tenant, async (tx) => {
        await loadCategory(tx, tenant, categoryId);
        const current = await tx.menuItem.findMany({ where: { categoryId }, select: { id: true } });
        checkSameSet(
          current.map((i) => i.id),
          ids,
        );
        for (const [position, id] of ids.entries()) {
          await tx.menuItem.update({ where: { id }, data: { position } });
        }
        const items = await tx.menuItem.findMany({
          where: { categoryId },
          include: itemInclude,
          orderBy: { position: 'asc' },
        });
        return { result: items.map((item) => toItem(item, images)) };
      });
    },

    /** Sets many catalog prices at once; unchanged prices emit nothing. */
    async setPrices(tenant: Tenant, input: z.output<typeof bulkPriceBody>): Promise<MenuItem[]> {
      const organizationId = tenant.organization.id;
      const prices = new Map(input.prices.map((p) => [p.itemId, p.priceMinor]));
      return commit(tenant, async (tx) => {
        const items = await tx.menuItem.findMany({
          where: { organizationId, id: { in: [...prices.keys()] } },
          include: itemInclude,
        });
        if (items.length !== prices.size) throw new NotFoundError('Item not found');
        const currency = await currencyOf(tx, organizationId);
        const emitted: EventEnvelope[] = [];
        const updated = [];
        for (const item of items) {
          const priceMinor = prices.get(item.id)!;
          if (priceMinor === item.priceMinor) {
            updated.push(item);
            continue;
          }
          updated.push(
            await tx.menuItem.update({
              where: { id: item.id },
              data: { priceMinor },
              include: itemInclude,
            }),
          );
          emitted.push(priceEvent(tenant, item.id, currency, priceMinor, item.priceMinor));
        }
        return { result: updated.map((item) => toItem(item, images)), events: emitted };
      });
    },

    // ------------------------------------------------------------------------ modifier groups

    async createModifierGroup(tenant: Tenant, input: ModifierGroupInput): Promise<ModifierGroup> {
      return commit(tenant, async (tx) => {
        const group = await tx.modifierGroup.create({
          data: {
            organizationId: tenant.organization.id,
            name: input.name,
            minSelect: input.minSelect,
            maxSelect: input.maxSelect,
            options: {
              create: input.options.map((option, position) => ({
                name: option.name,
                priceDeltaMinor: option.priceDeltaMinor,
                available: option.available,
                position,
              })),
            },
          },
          include: groupInclude,
        });
        return { result: toModifierGroup(group) };
      });
    },

    /** Replaces a group: options keep their ids when sent with them; missing ones are removed. */
    async replaceModifierGroup(
      tenant: Tenant,
      id: string,
      input: ModifierGroupInput,
    ): Promise<ModifierGroup> {
      return commit(tenant, async (tx) => {
        const group = await tx.modifierGroup.findFirst({
          where: { id, organizationId: tenant.organization.id },
          include: groupInclude,
        });
        if (!group) throw new NotFoundError('Modifier group not found');
        const existing = new Set(group.options.map((option) => option.id));
        const kept = new Set<string>();
        for (const option of input.options) {
          if (option.id && !existing.has(option.id)) {
            throw new InvalidReferenceError('Unknown option');
          }
          if (option.id) kept.add(option.id);
        }

        await tx.modifierOption.deleteMany({
          where: { groupId: id, id: { notIn: [...kept] } },
        });
        for (const [position, option] of input.options.entries()) {
          const data = {
            name: option.name,
            priceDeltaMinor: option.priceDeltaMinor,
            available: option.available,
            position,
          };
          if (option.id) await tx.modifierOption.update({ where: { id: option.id }, data });
          else await tx.modifierOption.create({ data: { ...data, groupId: id } });
        }
        const updated = await tx.modifierGroup.update({
          where: { id },
          data: { name: input.name, minSelect: input.minSelect, maxSelect: input.maxSelect },
          include: groupInclude,
        });
        return { result: toModifierGroup(updated) };
      });
    },

    /** Removes the group from every item that used it. */
    async deleteModifierGroup(tenant: Tenant, id: string): Promise<void> {
      await commit(tenant, async (tx) => {
        const group = await tx.modifierGroup.findFirst({
          where: { id, organizationId: tenant.organization.id },
        });
        if (!group) throw new NotFoundError('Modifier group not found');
        await tx.modifierGroup.delete({ where: { id } });
        return { result: undefined };
      });
    },

    // --------------------------------------------------------------------------------- images

    signImageUpload(tenant: Tenant): ImageUploadSignature {
      return images.signUpload(imageFolder(tenant.organization.id));
    },
  };
}

export type CatalogService = ReturnType<typeof createCatalogService>;
