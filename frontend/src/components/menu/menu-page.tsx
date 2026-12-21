'use client';

import { Ban, Eye, Layers, UtensilsCrossed } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { PageHeader } from '@/components/page-header';
import { Button } from '@dishpatch/ui/components/button';
import { Select } from '@dishpatch/ui/components/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dishpatch/ui/components/tabs';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { CURRENCIES } from '@dishpatch/ui/lib/money';
import { useGetCatalogQuery, useSetCatalogSettingsMutation } from '@/store/api/catalog-api';
import { useListBranchesQuery } from '@/store/api/organization-api';
import { AvailabilityBoard } from './availability-board';
import { BranchPicker } from './branch-picker';
import { MenuEditor } from './menu-editor';
import { MenuPreview } from './menu-preview';
import { ModifierGroups } from './modifier-groups';

const TABS = ['items', 'modifiers', 'board', 'preview'] as const;
type Tab = (typeof TABS)[number];

export function MenuPage() {
  const { active } = useActiveOrganization();
  const org = active!;
  const isOwner = org.role === 'org_owner';
  const router = useRouter();
  const requested = useSearchParams().get('tab') as Tab | null;
  // The kitchen opens on the 86 board; owners on the editor.
  const tab: Tab = requested && TABS.includes(requested) ? requested : isOwner ? 'items' : 'board';

  const catalog = useGetCatalogQuery(org.id);
  const branches = useListBranchesQuery(org.id);
  const [picked, setPicked] = useState<string | null>(null);
  const branchId = org.branchId ?? picked ?? branches.data?.[0]?.id ?? null;
  const [setSettings, savingSettings] = useSetCatalogSettingsMutation();

  if (catalog.isLoading || branches.isLoading) return <FullPageSpinner label="Loading the menu" />;
  if (!catalog.data) {
    return (
      <FullPageMessage
        title="We couldn’t load the menu"
        description={errorMessage(catalog.error)}
        action={<Button onClick={() => catalog.refetch()}>Try again</Button>}
      />
    );
  }
  const c = catalog.data;
  const branchList = branches.data ?? [];
  const soldOutNote = `${c.items.length} item${c.items.length === 1 ? '' : 's'} in ${c.categories.length} categor${c.categories.length === 1 ? 'y' : 'ies'}`;
  const needsBranch = tab === 'board' || tab === 'preview';

  return (
    <>
      <PageHeader
        title="Menu"
        description={
          isOwner
            ? `One menu for every branch. ${soldOutNote}. Edits go live as soon as you save.`
            : `${soldOutNote}. Mark dishes sold out for your branch on the 86 board.`
        }
        actions={
          isOwner && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Currency</span>
              <Select
                aria-label="Menu currency"
                size="sm"
                className="w-28"
                disabled={savingSettings.isLoading}
                value={c.currency}
                options={[...new Set([c.currency, ...CURRENCIES])].map((code) => ({
                  value: code,
                  label: code,
                }))}
                onValueChange={(currency) =>
                  setSettings({ currency })
                    .unwrap()
                    .then(() => toast.success(`Prices are now in ${currency}`))
                    .catch((e: unknown) => toast.error(errorMessage(e)))
                }
              />
            </div>
          )
        }
      />
      <Tabs
        value={tab}
        onValueChange={(value) => router.replace(`?tab=${String(value)}`, { scroll: false })}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="items">
              <UtensilsCrossed /> Items
            </TabsTrigger>
            <TabsTrigger value="modifiers">
              <Layers /> Modifiers
            </TabsTrigger>
            <TabsTrigger value="board">
              <Ban /> 86 board
            </TabsTrigger>
            <TabsTrigger value="preview">
              <Eye /> Preview
            </TabsTrigger>
          </TabsList>
          {needsBranch && branchList.length > 0 && (
            <BranchPicker
              branches={branchList}
              value={branchId}
              onChange={setPicked}
              locked={Boolean(org.branchId)}
            />
          )}
        </div>

        <TabsContent value="items" className="mt-6">
          <MenuEditor catalog={c} canEdit={isOwner} />
        </TabsContent>
        <TabsContent value="modifiers" className="mt-6">
          <ModifierGroups catalog={c} canEdit={isOwner} />
        </TabsContent>
        <TabsContent value="board" className="mt-6">
          {branchId ? (
            <AvailabilityBoard
              key={branchId}
              catalog={c}
              branchId={branchId}
              canOverride={isOwner || org.role === 'branch_manager'}
            />
          ) : (
            <NoBranch />
          )}
        </TabsContent>
        <TabsContent value="preview" className="mt-6">
          {branchId ? <MenuPreview key={branchId} branchId={branchId} /> : <NoBranch />}
        </TabsContent>
      </Tabs>
    </>
  );
}

function NoBranch() {
  return (
    <p className="rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
      Add a branch first: the 86 board and preview work per branch.
    </p>
  );
}
