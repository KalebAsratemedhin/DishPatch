import { idParam, requireOrgRole, validateBody } from '@dishpatch/common';
import {
  bulkPriceBody,
  catalogSettingsBody,
  categoryBody,
  itemBody,
  modifierGroupBody,
  reorderBody,
  updateCategoryBody,
  updateItemBody,
} from '@dishpatch/contracts';
import { Router } from 'express';
import type { CatalogService } from './catalog.service.js';

const categoryId = (value: unknown) => idParam(value, 'Category not found');
const itemId = (value: unknown) => idParam(value, 'Item not found');
const groupId = (value: unknown) => idParam(value, 'Modifier group not found');

/** The shared catalog: every member reads it (the 86 board needs it), owners edit it. */
export function catalogRoutes(catalog: CatalogService) {
  const router = Router();
  const owner = (req: Parameters<typeof requireOrgRole>[0]) => requireOrgRole(req, 'org_owner');

  router.get('/catalog', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager', 'branch_staff');
    res.json(await catalog.get(tenant));
  });

  router.put('/catalog/settings', validateBody(catalogSettingsBody), async (req, res) => {
    res.json(await catalog.setSettings(owner(req), req.body));
  });

  router.post('/catalog/categories', validateBody(categoryBody), async (req, res) => {
    res.status(201).json(await catalog.createCategory(owner(req), req.body));
  });

  router.put('/catalog/categories/order', validateBody(reorderBody), async (req, res) => {
    res.json(await catalog.reorderCategories(owner(req), req.body.ids));
  });

  router.patch('/catalog/categories/:id', validateBody(updateCategoryBody), async (req, res) => {
    res.json(await catalog.updateCategory(owner(req), categoryId(req.params.id), req.body));
  });

  router.delete('/catalog/categories/:id', async (req, res) => {
    await catalog.deleteCategory(owner(req), categoryId(req.params.id));
    res.status(204).end();
  });

  router.put('/catalog/categories/:id/items/order', validateBody(reorderBody), async (req, res) => {
    res.json(await catalog.reorderItems(owner(req), categoryId(req.params.id), req.body.ids));
  });

  router.post('/catalog/items', validateBody(itemBody), async (req, res) => {
    res.status(201).json(await catalog.createItem(owner(req), req.body));
  });

  router.put('/catalog/prices', validateBody(bulkPriceBody), async (req, res) => {
    res.json(await catalog.setPrices(owner(req), req.body));
  });

  router.patch('/catalog/items/:id', validateBody(updateItemBody), async (req, res) => {
    res.json(await catalog.updateItem(owner(req), itemId(req.params.id), req.body));
  });

  router.delete('/catalog/items/:id', async (req, res) => {
    await catalog.deleteItem(owner(req), itemId(req.params.id));
    res.status(204).end();
  });

  router.post('/catalog/modifier-groups', validateBody(modifierGroupBody), async (req, res) => {
    res.status(201).json(await catalog.createModifierGroup(owner(req), req.body));
  });

  router.put('/catalog/modifier-groups/:id', validateBody(modifierGroupBody), async (req, res) => {
    res.json(await catalog.replaceModifierGroup(owner(req), groupId(req.params.id), req.body));
  });

  router.delete('/catalog/modifier-groups/:id', async (req, res) => {
    await catalog.deleteModifierGroup(owner(req), groupId(req.params.id));
    res.status(204).end();
  });

  router.post('/catalog/images/signature', (req, res) => {
    res.json(catalog.signImageUpload(owner(req)));
  });

  return router;
}
