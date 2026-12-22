import {
  requiredDocuments,
  type Courier,
  type CourierDetail,
  type CourierDocument,
  type CourierSummary,
  type DocumentKind,
  type Shift,
  type ShiftTemplate,
  type Zone,
} from '@dishpatch/contracts';
import type {
  Courier as CourierRow,
  CourierDocument as DocumentRow,
  CourierStatusChange,
  Shift as ShiftRow,
  ShiftAssignment,
  ShiftTemplate as TemplateRow,
  Zone as ZoneRow,
} from '../../generated/prisma/client.js';

export const toZone = (zone: ZoneRow): Zone => ({
  id: zone.id,
  name: zone.name,
  city: zone.city,
  center: { lat: zone.centerLat, lng: zone.centerLng },
  radiusKm: zone.radiusKm,
  timezone: zone.timezone,
  active: zone.active,
  surchargeMinor: zone.surchargeMinor,
});

const toDocument = (doc: DocumentRow): CourierDocument => ({
  id: doc.id,
  kind: doc.kind,
  status: doc.status,
  reviewNote: doc.reviewNote,
  fileName: doc.fileName,
  uploadedAt: doc.uploadedAt.toISOString(),
  reviewedAt: doc.reviewedAt?.toISOString() ?? null,
});

/** The latest upload of each kind: earlier ones are replaced. */
export function latestDocuments(docs: DocumentRow[]): DocumentRow[] {
  const latest = new Map<DocumentKind, DocumentRow>();
  for (const doc of docs) {
    const seen = latest.get(doc.kind);
    if (!seen || seen.uploadedAt < doc.uploadedAt) latest.set(doc.kind, doc);
  }
  return [...latest.values()];
}

export function missingDocuments(courier: Pick<CourierRow, 'vehicle'>, docs: DocumentRow[]) {
  const approved = new Set(
    latestDocuments(docs)
      .filter((d) => d.status === 'approved')
      .map((d) => d.kind),
  );
  return requiredDocuments(courier.vehicle).filter((kind) => !approved.has(kind));
}

export type CourierWith = CourierRow & { zone: ZoneRow; documents: DocumentRow[] };

export const toCourier = (courier: CourierWith): Courier => ({
  id: courier.id,
  userId: courier.userId,
  name: courier.name,
  email: courier.email,
  phone: courier.phone,
  status: courier.status,
  zone: { id: courier.zone.id, name: courier.zone.name, timezone: courier.zone.timezone },
  vehicle: courier.vehicle,
  vehiclePlate: courier.vehiclePlate,
  about: courier.about,
  availability: courier.availability,
  availabilityChangedAt: courier.availabilityChangedAt.toISOString(),
  rating:
    courier.ratingCount > 0 && courier.ratingAverage !== null
      ? { average: courier.ratingAverage, count: courier.ratingCount }
      : null,
  documents: latestDocuments(courier.documents)
    .sort((a, b) => a.kind.localeCompare(b.kind))
    .map(toDocument),
  missingDocuments: missingDocuments(courier, courier.documents),
  appliedAt: courier.appliedAt.toISOString(),
  activatedAt: courier.activatedAt?.toISOString() ?? null,
  statusNote: courier.statusNote,
});

export const toCourierDetail = (
  courier: CourierWith & { history: CourierStatusChange[] },
): CourierDetail => ({
  ...toCourier(courier),
  opsNotes: courier.opsNotes,
  history: [...courier.history]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((h) => ({
      from: h.fromStatus,
      to: h.toStatus,
      note: h.note,
      by: h.actorName,
      at: h.createdAt.toISOString(),
    })),
});

export function toCourierSummary(courier: CourierWith): CourierSummary {
  const latest = latestDocuments(courier.documents);
  const required = requiredDocuments(courier.vehicle);
  return {
    id: courier.id,
    name: courier.name,
    email: courier.email,
    phone: courier.phone,
    status: courier.status,
    zone: { id: courier.zone.id, name: courier.zone.name },
    vehicle: courier.vehicle,
    availability: courier.availability,
    availabilityChangedAt: courier.availabilityChangedAt.toISOString(),
    appliedAt: courier.appliedAt.toISOString(),
    documents: {
      approved: required.filter((kind) =>
        latest.some((d) => d.kind === kind && d.status === 'approved'),
      ).length,
      required: required.length,
      pending: latest.filter((d) => d.status === 'pending').length,
    },
  };
}

export const toTemplate = (t: TemplateRow): ShiftTemplate => ({
  id: t.id,
  zoneId: t.zoneId,
  name: t.name,
  weekdays: [...t.weekdays].sort(),
  start: t.start,
  end: t.end,
  capacity: t.capacity,
});

export type ShiftWith = ShiftRow & {
  zone: ZoneRow;
  assignments: (ShiftAssignment & { courier: { name: string } })[];
};

export const toShift = (shift: ShiftWith): Shift => {
  const assignments = shift.assignments
    .filter((a) => a.status !== 'cancelled')
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return {
    id: shift.id,
    zoneId: shift.zoneId,
    zoneName: shift.zone.name,
    timezone: shift.zone.timezone,
    startsAt: shift.startsAt.toISOString(),
    endsAt: shift.endsAt.toISOString(),
    capacity: shift.capacity,
    status: shift.status,
    notes: shift.notes,
    filled: assignments.length,
    assignments: assignments.map((a) => ({
      courierId: a.courierId,
      courierName: a.courier.name,
      status: a.status,
      source: a.source,
      clockedInAt: a.clockedInAt?.toISOString() ?? null,
      clockedOutAt: a.clockedOutAt?.toISOString() ?? null,
    })),
  };
};
