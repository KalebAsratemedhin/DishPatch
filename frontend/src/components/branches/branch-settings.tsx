'use client';

import { ClipboardList, Clock, Store } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { PageHeader } from '@/components/page-header';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@dishpatch/ui/components/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dishpatch/ui/components/tabs';
import { OrderSettingsForm } from '@/components/orders/order-settings-form';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage, errorStatus } from '@dishpatch/ui/lib/api-error';
import {
  useGetBranchQuery,
  useSetServiceHoursMutation,
  useUpdateBranchMutation,
} from '@/store/api/organization-api';
import { BranchForm } from './branch-form';
import { branchStatusNow, weekdayIn } from './hours';
import { StatusPill } from './status-pill';
import { HOURS_PRESETS } from './service-hours-editor';
import { ServiceHoursForm } from './service-hours-form';

export function BranchSettings() {
  const { id } = useParams<{ id: string }>();
  const tab = useSearchParams().get('tab') ?? 'details';
  const router = useRouter();
  const { active } = useActiveOrganization();
  const branch = useGetBranchQuery({ organizationId: active!.id, id });
  const [update, { isLoading: toggling }] = useUpdateBranchMutation();
  const [setHours] = useSetServiceHoursMutation();
  const canEdit = active!.role === 'org_owner' || active!.role === 'branch_manager';

  if (branch.isLoading) return <FullPageSpinner />;
  if (!branch.data) {
    const status = errorStatus(branch.error);
    return (
      <FullPageMessage
        title={status === 403 ? 'This isn’t your branch' : 'Branch not found'}
        description={status === 403 || status === 404 ? undefined : errorMessage(branch.error)}
        action={
          <Link href="/dashboard" className={buttonVariants({ variant: 'outline' })}>
            Back to the overview
          </Link>
        }
      />
    );
  }
  const b = branch.data;
  const { lat, lng } = b.location;
  const map = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

  return (
    <>
      <PageHeader
        title={b.name}
        description={`${b.address.line1}, ${b.address.city}`}
        actions={
          <div className="flex items-center gap-2">
            <StatusPill status={branchStatusNow(b)} />
            {canEdit && (
              <Button
                variant="outline"
                size="sm"
                disabled={toggling}
                onClick={() =>
                  update({ id: b.id, body: { active: !b.active } })
                    .unwrap()
                    .then(() => toast.success(b.active ? 'Orders paused' : 'Taking orders again'))
                    .catch((e: unknown) => toast.error(errorMessage(e)))
                }
              >
                {b.active ? 'Pause orders' : 'Resume orders'}
              </Button>
            )}
          </div>
        }
      />
      <Tabs
        value={tab}
        onValueChange={(value) => router.replace(`?tab=${String(value)}`, { scroll: false })}
      >
        <TabsList>
          <TabsTrigger value="details">
            <Store /> Details
          </TabsTrigger>
          <TabsTrigger value="hours">
            <Clock /> Opening hours
          </TabsTrigger>
          <TabsTrigger value="orders">
            <ClipboardList /> Orders
          </TabsTrigger>
        </TabsList>
        <TabsContent value="details" className="mt-6 grid max-w-6xl gap-6">
          {canEdit ? (
            <BranchForm
              key={b.updatedAt}
              mode="edit"
              branch={b}
              submitLabel="Save changes"
              onSubmit={async (body) => {
                await update({ id: b.id, body }).unwrap();
                toast.success('Saved');
              }}
            />
          ) : (
            <div className="grid max-w-2xl gap-6">
              <Card>
                <CardHeader>
                  <CardTitle>On the map</CardTitle>
                  <CardDescription>
                    {lat.toFixed(5)}, {lng.toFixed(5)} · delivers within {b.deliveryRadiusKm} km ·{' '}
                    <a href={map} target="_blank" rel="noreferrer" className="underline">
                      Open in OpenStreetMap
                    </a>
                  </CardDescription>
                </CardHeader>
              </Card>
              <Card>
                <CardContent className="grid gap-1 text-sm">
                  <p>
                    {[
                      b.address.line1,
                      b.address.line2,
                      b.address.city,
                      b.address.postalCode,
                      b.address.country,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                  {b.phone && <p>{b.phone}</p>}
                  <p className="text-muted-foreground">{b.timezone.replaceAll('_', ' ')}</p>
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>
        <TabsContent value="hours" className="mt-6">
          <ServiceHoursForm
            key={b.updatedAt}
            initial={b.serviceHours}
            disabled={!canEdit}
            presets={canEdit ? HOURS_PRESETS : undefined}
            today={weekdayIn(b.timezone)}
            timezone={b.timezone}
            trackChanges
            submitLabel="Save hours"
            onSubmit={async (hours) => {
              await setHours({ id: b.id, hours }).unwrap();
              toast.success('Opening hours saved');
            }}
          />
        </TabsContent>
        <TabsContent value="orders" className="mt-6">
          <OrderSettingsForm branchId={b.id} canEdit={canEdit} />
        </TabsContent>
      </Tabs>
    </>
  );
}
