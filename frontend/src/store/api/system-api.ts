import { baseApi } from './base-api';

export interface GatewayInfo {
  service: string;
  routes: string[];
}

export const systemApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getGatewayInfo: build.query<GatewayInfo, void>({ query: () => '/' }),
  }),
});

export const { useGetGatewayInfoQuery } = systemApi;
