import type { GeocodeResult, GeoPoint } from '@dishpatch/contracts';
import { baseApi } from './base-api';

/** Address search and reverse lookup (through merchant-service, which throttles and caches). */
export const geocodingApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    searchAddress: build.query<GeocodeResult[], string>({
      query: (q) => ({ url: '/merchant/geocoding/search', params: { q } }),
      keepUnusedDataFor: 600,
    }),
    reverseGeocode: build.query<GeocodeResult, GeoPoint>({
      query: ({ lat, lng }) => ({
        url: '/merchant/geocoding/reverse',
        params: { lat: lat.toFixed(5), lng: lng.toFixed(5) },
      }),
      keepUnusedDataFor: 600,
    }),
  }),
});

export const { useLazySearchAddressQuery, useLazyReverseGeocodeQuery } = geocodingApi;
