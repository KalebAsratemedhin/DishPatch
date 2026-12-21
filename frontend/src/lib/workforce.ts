import type { Availability, CourierStatus, DocumentKind, Vehicle } from '@dishpatch/contracts';

export const STATUS_LABELS: Record<CourierStatus, string> = {
  applied: 'Applied',
  screening: 'Screening',
  documents_verified: 'Documents verified',
  trained: 'Trained',
  active: 'Active',
  suspended: 'Suspended',
  rejected: 'Rejected',
};

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'destructive';
export const STATUS_TONES: Record<CourierStatus, Tone> = {
  applied: 'warning',
  screening: 'primary',
  documents_verified: 'primary',
  trained: 'primary',
  active: 'success',
  suspended: 'destructive',
  rejected: 'neutral',
};

/** What happens at each onboarding step, for the courier. */
export const STEP_HELP: Record<CourierStatus, string> = {
  applied: 'We’ve got your application. Upload your documents so we can start screening.',
  screening: 'We’re looking over your application and documents.',
  documents_verified: 'Your documents are checked. Next: a short training session.',
  trained: 'Training done. We’ll activate your account shortly.',
  active: 'You’re ready to deliver.',
  suspended: 'Your account is paused.',
  rejected: 'Your application wasn’t accepted.',
};

export const AVAILABILITY_LABELS: Record<Availability, string> = {
  offline: 'Offline',
  available: 'Available',
  on_delivery: 'On a delivery',
  break: 'On a break',
};
export const AVAILABILITY_TONES: Record<Availability, Tone> = {
  offline: 'neutral',
  available: 'success',
  on_delivery: 'primary',
  break: 'warning',
};

export const VEHICLE_LABELS: Record<Vehicle, string> = {
  bicycle: 'Bicycle',
  e_bike: 'E-bike',
  scooter: 'Scooter',
  motorbike: 'Motorbike',
  car: 'Car',
};

export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  id_document: 'Photo ID',
  right_to_work: 'Right to work',
  driving_licence: 'Driving licence',
  insurance: 'Insurance',
  vehicle_registration: 'Vehicle registration',
};
export const DOCUMENT_HELP: Record<DocumentKind, string> = {
  id_document: 'Passport, national ID card or driving licence.',
  right_to_work: 'Proof you can work here: a visa, residence permit or share code.',
  driving_licence: 'Both sides, if it has two.',
  insurance: 'Cover for delivering food (hire and reward).',
  vehicle_registration: 'The registration document for your vehicle.',
};

/** Times shown in the zone's own time zone. */
export function zoneTime(iso: string, timeZone: string, options?: Intl.DateTimeFormatOptions) {
  return new Date(iso).toLocaleTimeString(undefined, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    ...options,
  });
}
export function zoneDate(iso: string, timeZone: string, options?: Intl.DateTimeFormatOptions) {
  return new Date(iso).toLocaleDateString(undefined, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...options,
  });
}
export const shiftHours = (startsAt: string, endsAt: string, timeZone: string) =>
  `${zoneTime(startsAt, timeZone)} – ${zoneTime(endsAt, timeZone)}`;
