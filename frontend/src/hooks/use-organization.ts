'use client';

import type { MyOrganization } from '@dishpatch/contracts';
import { useCallback, useEffect } from 'react';
import { useListMyOrganizationsQuery } from '@/store/api/organization-api';
import { organizationSelected } from '@/store/auth-slice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

const STORAGE_KEY = 'dishpatch.organizationId';

/**
 * The organizations the user belongs to and the one they are working in (remembered across
 * visits). Every API request carries the active one as x-organization-id.
 */
export function useActiveOrganization() {
  const { status, organizationId } = useAppSelector((state) => state.auth);
  const dispatch = useAppDispatch();
  const query = useListMyOrganizationsQuery(undefined, { skip: status !== 'authenticated' });
  const organizations = query.data ?? [];
  const active: MyOrganization | null = organizations.find((o) => o.id === organizationId) ?? null;

  const select = useCallback(
    (id: string) => {
      localStorage.setItem(STORAGE_KEY, id);
      dispatch(organizationSelected(id));
    },
    [dispatch],
  );

  // Pick the remembered organization, or the first, once the list is known. Waits while the list
  // refreshes: a newly created organization is selected before the list includes it.
  useEffect(() => {
    if (!query.data || active || query.isFetching) return;
    const stored = localStorage.getItem(STORAGE_KEY);
    const pick = query.data.find((o) => o.id === stored) ?? query.data[0];
    if (pick) select(pick.id);
  }, [query.data, query.isFetching, active, select]);

  return {
    organizations,
    active,
    /** True until the list has loaded and one is selected. */
    isLoading: query.isLoading || (organizations.length > 0 && !active),
    /** True until the list itself has loaded once. */
    isListLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    select,
  };
}
