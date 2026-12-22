import { z } from 'zod';

/**
 * Courier workforce (logistics-service → workforce): service zones, courier applications and
 * onboarding, documents, shifts, clock-in/out and availability.
 */

// ---------------------------------------------------------------------------------------------
// Zones: the areas couriers work in. Shifts are planned per zone.
// ---------------------------------------------------------------------------------------------

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

export const zoneBody = z.object({
  name: z.string().trim().min(1, 'Name the zone').max(80),
  city: z.string().trim().min(1, 'Enter the city').max(100),
  center: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  radiusKm: z.number().min(0.5, 'At least 0.5 km').max(100, 'At most 100 km'),
  timezone: z.string().min(1).max(64),
  active: z.boolean().default(true),
  /** Added to the price of each delivery here (hard-to-reach areas), in billing's minor units. */
  surchargeMinor: z.number().int().min(0).max(10_000, 'At most 100').default(0),
});
export type ZoneBody = z.input<typeof zoneBody>;

export interface Zone {
  id: string;
  name: string;
  city: string;
  center: { lat: number; lng: number };
  radiusKm: number;
  timezone: string;
  active: boolean;
  surchargeMinor: number;
}

// ---------------------------------------------------------------------------------------------
// Couriers: the onboarding pipeline, then work.
// ---------------------------------------------------------------------------------------------

/** In order; `rejected` and `suspended` sit outside the happy path. */
export const COURIER_STATUSES = [
  'applied',
  'screening',
  'documents_verified',
  'trained',
  'active',
  'suspended',
  'rejected',
] as const;
export type CourierStatus = (typeof COURIER_STATUSES)[number];

/** Couriers still going through onboarding. */
export const PIPELINE_STATUSES = ['applied', 'screening', 'documents_verified', 'trained'] as const;

export const VEHICLES = ['bicycle', 'e_bike', 'scooter', 'motorbike', 'car'] as const;
export type Vehicle = (typeof VEHICLES)[number];
/** Motorised vehicles need a licence, insurance and a plate. */
export const MOTORISED: readonly Vehicle[] = ['scooter', 'motorbike', 'car'];

export const AVAILABILITIES = ['offline', 'available', 'on_delivery', 'break'] as const;
export type Availability = (typeof AVAILABILITIES)[number];

export const DOCUMENT_KINDS = [
  'id_document',
  'right_to_work',
  'driving_licence',
  'insurance',
  'vehicle_registration',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** The documents a courier with this vehicle must have approved before going further. */
export function requiredDocuments(vehicle: Vehicle): DocumentKind[] {
  return MOTORISED.includes(vehicle)
    ? ['id_document', 'right_to_work', 'driving_licence', 'insurance']
    : ['id_document', 'right_to_work'];
}

export const courierApplicationBody = z
  .object({
    phone: z.string().trim().min(5, 'Enter your phone number').max(40),
    zoneId: z.uuid('Pick where you want to deliver'),
    vehicle: z.enum(VEHICLES, { error: 'Pick your vehicle' }),
    vehiclePlate: optionalText(20),
    /** Experience, availability, languages: anything that helps screening. */
    about: optionalText(1000),
  })
  .refine((body) => !MOTORISED.includes(body.vehicle) || body.vehiclePlate !== null, {
    message: 'Enter the plate number',
    path: ['vehiclePlate'],
  });
export type CourierApplicationBody = z.input<typeof courierApplicationBody>;

/** What a courier can change themselves once they've applied. */
export const updateCourierProfileBody = z.object({
  phone: z.string().trim().min(5, 'Enter your phone number').max(40),
  vehiclePlate: optionalText(20),
});
export type UpdateCourierProfileBody = z.input<typeof updateCourierProfileBody>;

export const DOCUMENT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export interface CourierDocument {
  id: string;
  kind: DocumentKind;
  status: DocumentStatus;
  /** Why it was rejected, for the courier. */
  reviewNote: string | null;
  fileName: string | null;
  uploadedAt: string;
  reviewedAt: string | null;
}

export interface CourierStatusChange {
  from: CourierStatus | null;
  to: CourierStatus;
  note: string | null;
  by: string | null;
  at: string;
}

/** A courier as they see themselves (and as ops see them). */
export interface Courier {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  status: CourierStatus;
  zone: { id: string; name: string; timezone: string };
  vehicle: Vehicle;
  vehiclePlate: string | null;
  about: string | null;
  availability: Availability;
  availabilityChangedAt: string;
  /** From delivery ratings (Phase 5 onwards); null until rated. */
  rating: { average: number; count: number } | null;
  documents: CourierDocument[];
  /** Required documents not yet approved. */
  missingDocuments: DocumentKind[];
  appliedAt: string;
  activatedAt: string | null;
  /** Shown to the courier when rejected or suspended. */
  statusNote: string | null;
}

/** Ops' view: also the history and internal notes. */
export interface CourierDetail extends Courier {
  history: CourierStatusChange[];
  opsNotes: string | null;
}

/** One row of the roster. */
export interface CourierSummary {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: CourierStatus;
  zone: { id: string; name: string };
  vehicle: Vehicle;
  availability: Availability;
  availabilityChangedAt: string;
  appliedAt: string;
  /** Required documents approved, of how many. */
  documents: { approved: number; required: number; pending: number };
}

export const listCouriersQuery = z.object({
  status: z
    .string()
    .max(200)
    .optional()
    .transform((value) =>
      value
        ? value
            .split(',')
            .filter((s): s is CourierStatus => (COURIER_STATUSES as readonly string[]).includes(s))
        : undefined,
    ),
  zoneId: z.uuid().optional(),
  availability: z.enum(AVAILABILITIES).optional(),
  vehicle: z.enum(VEHICLES).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListCouriersQuery = z.input<typeof listCouriersQuery>;

export interface CourierPage {
  couriers: CourierSummary[];
  nextCursor: string | null;
}

/** Counts per status and availability, for the pipeline and the overview. */
export interface WorkforceStats {
  byStatus: Record<CourierStatus, number>;
  /** Active couriers by availability. */
  byAvailability: Record<Availability, number>;
  /** Documents waiting for review. */
  documentsToReview: number;
  shiftsToday: { total: number; underStaffed: number; couriersOnShift: number };
}

/** Moving a courier through the pipeline. */
export const courierTransitionBody = z.object({
  to: z.enum(COURIER_STATUSES),
  /** Required to reject or suspend (shown to the courier). */
  note: optionalText(500),
  /** Move to documents_verified without every document approved (checked in person). */
  overrideDocuments: z.boolean().default(false),
});
export type CourierTransitionBody = z.input<typeof courierTransitionBody>;

export const opsNotesBody = z.object({ opsNotes: optionalText(2000) });

// Documents: browsers upload straight to Cloudinary as private ("authenticated") files with a
// signature from logistics-service; only short-lived signed links can open them.

export interface DocumentUploadSignature {
  uploadUrl: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  type: 'authenticated';
}

export const documentBody = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  publicId: z.string().min(1).max(300),
  format: z
    .string()
    .trim()
    .max(10)
    .regex(/^[a-z0-9]+$/i),
  resourceType: z.enum(['image', 'raw']).default('image'),
  fileName: optionalText(200),
});
export type DocumentBody = z.input<typeof documentBody>;

export const documentReviewBody = z
  .object({
    status: z.enum(['approved', 'rejected']),
    note: optionalText(300),
  })
  .refine((body) => body.status === 'approved' || body.note !== null, {
    message: 'Tell the courier what’s wrong with it',
    path: ['note'],
  });
export type DocumentReviewBody = z.input<typeof documentReviewBody>;

export interface DocumentLink {
  url: string;
  expiresAt: string;
}

// ---------------------------------------------------------------------------------------------
// Shifts
// ---------------------------------------------------------------------------------------------

export const SHIFT_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const ASSIGNMENT_STATUSES = [
  'scheduled',
  'clocked_in',
  'completed',
  'no_show',
  'cancelled',
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

/** Times are wall-clock times in the zone's time zone; a shift ending at or before its start ends the next day. */
export const shiftBody = z.object({
  zoneId: z.uuid(),
  date,
  start: time,
  end: time,
  capacity: z.number().int().min(1).max(200),
  notes: optionalText(300),
});
export type ShiftBody = z.input<typeof shiftBody>;

export const updateShiftBody = shiftBody.omit({ zoneId: true });
export type UpdateShiftBody = z.input<typeof updateShiftBody>;

export const shiftTemplateBody = z.object({
  zoneId: z.uuid(),
  name: z.string().trim().min(1, 'Name the template').max(60),
  /** 0 = Monday … 6 = Sunday. */
  weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day').max(7),
  start: time,
  end: time,
  capacity: z.number().int().min(1).max(200),
});
export type ShiftTemplateBody = z.input<typeof shiftTemplateBody>;

export interface ShiftTemplate {
  id: string;
  zoneId: string;
  name: string;
  weekdays: number[];
  start: string;
  end: string;
  capacity: number;
}

/** Creates draft shifts for one week from the zone's templates (skipping ones already there). */
export const generateWeekBody = z.object({ zoneId: z.uuid(), weekStart: date });

export const publishShiftsBody = z.object({ shiftIds: z.array(z.uuid()).min(1).max(500) });

export interface ShiftAssignment {
  courierId: string;
  courierName: string;
  status: AssignmentStatus;
  /** Signed up themselves, or assigned by ops. */
  source: 'signup' | 'assigned';
  clockedInAt: string | null;
  clockedOutAt: string | null;
}

export interface Shift {
  id: string;
  zoneId: string;
  zoneName: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  status: ShiftStatus;
  notes: string | null;
  /** Not cancelled. */
  filled: number;
  assignments: ShiftAssignment[];
}

export const listShiftsQuery = z.object({
  zoneId: z.uuid().optional(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});
export type ListShiftsQuery = z.input<typeof listShiftsQuery>;

export const assignCourierBody = z.object({ courierId: z.uuid() });

/** A shift from the courier's side. */
export interface CourierShift {
  id: string;
  zoneName: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  notes: string | null;
  /** Their place on it, or null for an open shift they could take. */
  assignment: {
    status: AssignmentStatus;
    clockedInAt: string | null;
    clockedOutAt: string | null;
  } | null;
  spotsLeft: number;
  /** Clock-in opens shortly before the start and closes at the end. */
  canClockIn: boolean;
  /** Up to 12 hours before the start. */
  canCancel: boolean;
}

export interface CourierHome {
  courier: Courier;
  /** The shift they are clocked into, if any. */
  current: CourierShift | null;
  /** Their next shifts (up to 5) and open shifts in their zone over the next 7 days. */
  upcoming: CourierShift[];
  open: CourierShift[];
}

export const availabilityBody = z.object({ availability: z.enum(['available', 'break']) });

/** Minutes before a shift starts that clock-in opens. */
export const CLOCK_IN_EARLY_MINUTES = 15;
/** Hours before a shift that a courier can still drop it. */
export const CANCEL_CUTOFF_HOURS = 12;
