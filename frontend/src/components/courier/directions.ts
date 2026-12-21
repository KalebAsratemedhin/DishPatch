import type { DeliveryPlace } from '@dishpatch/contracts';

/** Opens the phone's maps app (Google Maps URLs work on iOS, Android and desktop). */
export const directionsUrl = (place: DeliveryPlace) =>
  `https://www.google.com/maps/dir/?api=1&destination=${place.location.lat},${place.location.lng}&travelmode=bicycling`;

export const oneLine = (place: DeliveryPlace) =>
  [place.address.line1, place.address.line2, place.address.postalCode, place.address.city]
    .filter(Boolean)
    .join(', ');
