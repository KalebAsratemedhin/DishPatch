import {
  serviceHoursSchema,
  type BranchItemState as BranchItemStateDto,
  type MenuCategory as MenuCategoryDto,
  type MenuItem as MenuItemDto,
  type ModifierGroup as ModifierGroupDto,
  type ServiceHours,
} from '@dishpatch/contracts';
import type {
  BranchItemState,
  ItemModifierGroup,
  MenuCategory,
  MenuItem,
  ModifierGroup,
  ModifierOption,
  Prisma,
} from '../../generated/prisma/client.js';
import type { ImageStore } from '../../infra/images.js';

export const DEFAULT_CURRENCY = 'USD';

export type GroupWithOptions = ModifierGroup & { options: ModifierOption[] };
export type ItemWithGroups = MenuItem & { modifierGroups: ItemModifierGroup[] };

/** A stored schedule (JSON column); anything unreadable counts as "no schedule". */
export function schedule(value: Prisma.JsonValue | null): ServiceHours | null {
  if (value === null) return null;
  const parsed = serviceHoursSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const toCategory = (category: MenuCategory): MenuCategoryDto => ({
  id: category.id,
  name: category.name,
  description: category.description,
  position: category.position,
  schedule: schedule(category.schedule),
});

export const toModifierGroup = (group: GroupWithOptions): ModifierGroupDto => ({
  id: group.id,
  name: group.name,
  minSelect: group.minSelect,
  maxSelect: group.maxSelect,
  options: [...group.options]
    .sort((a, b) => a.position - b.position)
    .map((option) => ({
      id: option.id,
      name: option.name,
      priceDeltaMinor: option.priceDeltaMinor,
      available: option.available,
    })),
});

export const toItem = (item: ItemWithGroups, images: ImageStore): MenuItemDto => ({
  id: item.id,
  categoryId: item.categoryId,
  name: item.name,
  description: item.description,
  priceMinor: item.priceMinor,
  prepTimeMinutes: item.prepTimeMinutes,
  available: item.available,
  schedule: schedule(item.schedule),
  modifierGroupIds: [...item.modifierGroups]
    .sort((a, b) => a.position - b.position)
    .map((link) => link.groupId),
  image: item.imagePublicId ? images.urls(item.imagePublicId) : null,
  position: item.position,
  updatedAt: item.updatedAt.toISOString(),
});

/** A branch's state as it stands at `at`: an "off until" that has passed reads as available. */
export const toBranchItemState = (state: BranchItemState, at: Date): BranchItemStateDto => {
  const expired = state.unavailableUntil !== null && state.unavailableUntil <= at;
  return {
    itemId: state.itemId,
    available: state.available || expired,
    unavailableUntil:
      state.available || expired ? null : (state.unavailableUntil?.toISOString() ?? null),
    hidden: state.hidden,
    priceMinor: state.priceMinor,
  };
};
