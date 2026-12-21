import type {
  BranchAvailabilityBody,
  BranchItemState,
  BranchOverrideBody,
  BulkPriceBody,
  Catalog,
  CatalogSettingsBody,
  CategoryBody,
  ImageUploadSignature,
  ItemBody,
  MenuCategory,
  MenuItem,
  ModifierGroup,
  ModifierGroupBody,
  PublicMenu,
  UpdateCategoryBody,
  UpdateItemBody,
} from '@dishpatch/contracts';
import { HEADERS } from '@dishpatch/contracts';
import { baseApi } from './base-api';

const scoped = (organizationId: string) => ({ [HEADERS.organizationId]: organizationId });

/** Every catalog edit changes what each branch serves. */
const EDITED = ['Catalog', 'PublicMenu'] as const;

export const catalogApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Keyed by organization, like the other organization-scoped reads. */
    getCatalog: build.query<Catalog, string>({
      query: (organizationId) => ({ url: '/merchant/catalog', headers: scoped(organizationId) }),
      providesTags: ['Catalog'],
    }),
    setCatalogSettings: build.mutation<Catalog, CatalogSettingsBody>({
      query: (body) => ({ url: '/merchant/catalog/settings', method: 'PUT', body }),
      invalidatesTags: [...EDITED],
    }),

    createCategory: build.mutation<MenuCategory, CategoryBody>({
      query: (body) => ({ url: '/merchant/catalog/categories', method: 'POST', body }),
      invalidatesTags: [...EDITED],
    }),
    updateCategory: build.mutation<MenuCategory, { id: string; body: UpdateCategoryBody }>({
      query: ({ id, body }) => ({
        url: `/merchant/catalog/categories/${id}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: [...EDITED],
    }),
    deleteCategory: build.mutation<void, string>({
      query: (id) => ({ url: `/merchant/catalog/categories/${id}`, method: 'DELETE' }),
      invalidatesTags: [...EDITED],
    }),
    /** Optimistic: the list keeps the dropped order while saving. */
    reorderCategories: build.mutation<MenuCategory[], { organizationId: string; ids: string[] }>({
      query: ({ ids }) => ({
        url: '/merchant/catalog/categories/order',
        method: 'PUT',
        body: { ids },
      }),
      async onQueryStarted({ organizationId, ids }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          catalogApi.util.updateQueryData('getCatalog', organizationId, (draft) => {
            draft.categories.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
            draft.categories.forEach((c, i) => (c.position = i));
          }),
        );
        queryFulfilled.catch(patch.undo);
      },
      invalidatesTags: [...EDITED],
    }),

    createItem: build.mutation<MenuItem, ItemBody>({
      query: (body) => ({ url: '/merchant/catalog/items', method: 'POST', body }),
      invalidatesTags: [...EDITED],
    }),
    updateItem: build.mutation<
      MenuItem,
      { id: string; body: UpdateItemBody; organizationId?: string }
    >({
      query: ({ id, body }) => ({ url: `/merchant/catalog/items/${id}`, method: 'PATCH', body }),
      // Optimistic for quick switches (e.g. available) when the organization is given.
      async onQueryStarted({ id, body, organizationId }, { dispatch, queryFulfilled }) {
        if (!organizationId) return;
        const patch = dispatch(
          catalogApi.util.updateQueryData('getCatalog', organizationId, (draft) => {
            const item = draft.items.find((i) => i.id === id);
            if (item && body.available !== undefined) item.available = body.available;
          }),
        );
        queryFulfilled.catch(patch.undo);
      },
      invalidatesTags: [...EDITED],
    }),
    deleteItem: build.mutation<void, string>({
      query: (id) => ({ url: `/merchant/catalog/items/${id}`, method: 'DELETE' }),
      invalidatesTags: [...EDITED],
    }),
    reorderItems: build.mutation<
      MenuItem[],
      { organizationId: string; categoryId: string; ids: string[] }
    >({
      query: ({ categoryId, ids }) => ({
        url: `/merchant/catalog/categories/${categoryId}/items/order`,
        method: 'PUT',
        body: { ids },
      }),
      async onQueryStarted({ organizationId, ids }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          catalogApi.util.updateQueryData('getCatalog', organizationId, (draft) => {
            for (const item of draft.items) {
              const at = ids.indexOf(item.id);
              if (at >= 0) item.position = at;
            }
          }),
        );
        queryFulfilled.catch(patch.undo);
      },
      invalidatesTags: [...EDITED],
    }),
    setPrices: build.mutation<MenuItem[], BulkPriceBody>({
      query: (body) => ({ url: '/merchant/catalog/prices', method: 'PUT', body }),
      invalidatesTags: [...EDITED],
    }),

    createModifierGroup: build.mutation<ModifierGroup, ModifierGroupBody>({
      query: (body) => ({ url: '/merchant/catalog/modifier-groups', method: 'POST', body }),
      invalidatesTags: [...EDITED],
    }),
    replaceModifierGroup: build.mutation<ModifierGroup, { id: string; body: ModifierGroupBody }>({
      query: ({ id, body }) => ({
        url: `/merchant/catalog/modifier-groups/${id}`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: [...EDITED],
    }),
    deleteModifierGroup: build.mutation<void, string>({
      query: (id) => ({ url: `/merchant/catalog/modifier-groups/${id}`, method: 'DELETE' }),
      invalidatesTags: [...EDITED],
    }),

    signImageUpload: build.mutation<ImageUploadSignature, void>({
      query: () => ({ url: '/merchant/catalog/images/signature', method: 'POST' }),
    }),

    // ------------------------------------------------------------------------ one branch

    getMenuStates: build.query<BranchItemState[], string>({
      query: (branchId) => `/merchant/branches/${branchId}/menu-states`,
      providesTags: (_r, _e, branchId) => [{ type: 'MenuStates', id: branchId }],
    }),
    /** Optimistic: the 86 board flips at once and rolls back if saving fails. */
    setItemAvailability: build.mutation<
      BranchItemState,
      { branchId: string; itemId: string; body: BranchAvailabilityBody }
    >({
      query: ({ branchId, itemId, body }) => ({
        url: `/merchant/branches/${branchId}/items/${itemId}/availability`,
        method: 'PUT',
        body,
      }),
      async onQueryStarted({ branchId, itemId, body }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          catalogApi.util.updateQueryData('getMenuStates', branchId, (draft) => {
            const state = draft.find((s) => s.itemId === itemId);
            if (state) {
              state.available = body.available;
              state.unavailableUntil = null;
            } else {
              draft.push({
                itemId,
                available: body.available,
                unavailableUntil: null,
                hidden: false,
                priceMinor: null,
              });
            }
          }),
        );
        try {
          const { data } = await queryFulfilled;
          dispatch(
            catalogApi.util.updateQueryData('getMenuStates', branchId, (draft) => {
              const at = draft.findIndex((s) => s.itemId === itemId);
              if (at >= 0) draft[at] = data;
            }),
          );
        } catch {
          patch.undo();
        }
      },
      invalidatesTags: (_r, _e, { branchId }) => [{ type: 'PublicMenu', id: branchId }],
    }),
    setItemOverride: build.mutation<
      BranchItemState,
      { branchId: string; itemId: string; body: BranchOverrideBody }
    >({
      query: ({ branchId, itemId, body }) => ({
        url: `/merchant/branches/${branchId}/items/${itemId}/override`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: (_r, _e, { branchId }) => [
        { type: 'MenuStates', id: branchId },
        { type: 'PublicMenu', id: branchId },
      ],
    }),

    /** The customer-facing menu (public; no organization header needed). */
    getPublicMenu: build.query<PublicMenu, string>({
      query: (branchId) => `/merchant/public/branches/${branchId}/menu`,
      providesTags: (_r, _e, branchId) => ['PublicMenu', { type: 'PublicMenu', id: branchId }],
    }),
  }),
});

export const {
  useGetCatalogQuery,
  useSetCatalogSettingsMutation,
  useCreateCategoryMutation,
  useUpdateCategoryMutation,
  useDeleteCategoryMutation,
  useReorderCategoriesMutation,
  useCreateItemMutation,
  useUpdateItemMutation,
  useDeleteItemMutation,
  useReorderItemsMutation,
  useSetPricesMutation,
  useCreateModifierGroupMutation,
  useReplaceModifierGroupMutation,
  useDeleteModifierGroupMutation,
  useSignImageUploadMutation,
  useGetMenuStatesQuery,
  useSetItemAvailabilityMutation,
  useSetItemOverrideMutation,
  useGetPublicMenuQuery,
} = catalogApi;
