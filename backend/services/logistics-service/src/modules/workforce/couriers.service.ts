import { AppError, ConflictError, ForbiddenError, NotFoundError } from '@dishpatch/common';
import {
  ACTIVE_DELIVERY_STATUSES,
  courierActivated,
  courierSuspended,
  createEvent,
  type AVAILABILITIES,
  type Courier,
  type CourierDetail,
  type CourierPage,
  type CourierStatus,
  type DocumentLink,
  type DocumentUploadSignature,
  type UserActor,
  type WorkforceStats,
  type courierApplicationBody,
  type courierTransitionBody,
  type documentBody,
  type documentReviewBody,
  type listCouriersQuery,
  type updateCourierProfileBody,
  COURIER_STATUSES,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import { SERVICE } from '../../service.js';
import { returnToPool } from '../dispatch/lifecycle.js';
import { changeAvailability, clockOut } from './availability.js';
import type { OpsActor, WorkforceDeps } from './deps.js';
import {
  missingDocuments,
  toCourier,
  toCourierDetail,
  toCourierSummary,
  type CourierWith,
} from './mappers.js';

const meta = { producer: SERVICE };
const withRelations = { zone: true, documents: true } as const;

/** Where each status can go next. */
const NEXT: Record<CourierStatus, CourierStatus[]> = {
  applied: ['screening', 'rejected'],
  screening: ['documents_verified', 'rejected'],
  documents_verified: ['trained', 'rejected'],
  trained: ['active', 'rejected'],
  active: ['suspended'],
  suspended: ['active'],
  rejected: ['screening'],
};

const encodeCursor = (row: { appliedAt: Date; id: string }) =>
  Buffer.from(`${row.appliedAt.toISOString()}|${row.id}`).toString('base64url');
function decodeCursor(cursor: string) {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const date = new Date(at ?? '');
  if (!id || Number.isNaN(date.getTime())) throw new AppError(400, 'BAD_CURSOR', 'Invalid cursor');
  return { appliedAt: date, id };
}

const documentFolder = (courierId: string) => `dishpatch/couriers/${courierId}`;

/** Couriers: applying, the onboarding pipeline ops run, and their documents. */
export function createCouriersService({
  db,
  events,
  documents,
  dispatch,
  now = () => new Date(),
}: WorkforceDeps) {
  async function ownCourier(userId: string): Promise<CourierWith> {
    const courier = await db.courier.findUnique({ where: { userId }, include: withRelations });
    if (!courier) throw new AppError(404, 'NOT_APPLIED', 'You haven’t applied to deliver yet');
    return courier;
  }

  async function courierById(id: string) {
    const courier = await db.courier.findUnique({
      where: { id },
      include: { ...withRelations, history: true },
    });
    if (!courier) throw new NotFoundError('Courier not found');
    return courier;
  }

  async function activeZone(zoneId: string) {
    const zone = await db.zone.findUnique({ where: { id: zoneId } });
    if (!zone || !zone.active) {
      throw new AppError(400, 'ZONE_UNAVAILABLE', 'We aren’t taking couriers in that area');
    }
    return zone;
  }

  return {
    ownCourier,

    /** Applies (or re-applies after a rejection) to deliver with Dishpatch. */
    async apply(user: UserActor, input: z.output<typeof courierApplicationBody>): Promise<Courier> {
      if (user.platformRole && user.platformRole !== 'courier') {
        throw new ForbiddenError('Dishpatch staff accounts can’t apply to deliver');
      }
      await activeZone(input.zoneId);
      const existing = await db.courier.findUnique({ where: { userId: user.userId } });
      if (existing && existing.status !== 'rejected') {
        throw new ConflictError('You’ve already applied');
      }
      const data = {
        name: user.name,
        email: user.email,
        phone: input.phone,
        zoneId: input.zoneId,
        vehicle: input.vehicle,
        vehiclePlate: input.vehiclePlate,
        about: input.about,
        status: 'applied' as const,
        statusNote: null,
        appliedAt: now(),
      };
      const courier = await db.$transaction(async (tx) => {
        const row = existing
          ? await tx.courier.update({ where: { id: existing.id }, data })
          : await tx.courier.create({ data: { ...data, userId: user.userId } });
        await tx.courierStatusChange.create({
          data: {
            courierId: row.id,
            fromStatus: existing?.status ?? null,
            toStatus: 'applied',
            note: existing ? 'Applied again' : null,
            actorId: user.userId,
            actorName: user.name,
          },
        });
        return tx.courier.findUniqueOrThrow({ where: { id: row.id }, include: withRelations });
      });
      return toCourier(courier);
    },

    async mine(userId: string): Promise<Courier> {
      return toCourier(await ownCourier(userId));
    },

    async updateProfile(
      userId: string,
      input: z.output<typeof updateCourierProfileBody>,
    ): Promise<Courier> {
      const courier = await ownCourier(userId);
      const updated = await db.courier.update({
        where: { id: courier.id },
        data: { phone: input.phone, vehiclePlate: input.vehiclePlate },
        include: withRelations,
      });
      return toCourier(updated);
    },

    async signDocumentUpload(userId: string): Promise<DocumentUploadSignature> {
      const courier = await ownCourier(userId);
      if (courier.status === 'rejected')
        throw new ForbiddenError('Apply again to upload documents');
      return documents.signUpload(documentFolder(courier.id));
    },

    /** Records an upload; it replaces any earlier document of the same kind. */
    async addDocument(userId: string, input: z.output<typeof documentBody>): Promise<Courier> {
      const courier = await ownCourier(userId);
      if (courier.status === 'rejected')
        throw new ForbiddenError('Apply again to upload documents');
      if (!input.publicId.startsWith(`${documentFolder(courier.id)}/`)) {
        throw new AppError(
          400,
          'BAD_DOCUMENT',
          'Upload the file with the signature you were given',
        );
      }
      await db.$transaction([
        db.courierDocument.deleteMany({ where: { courierId: courier.id, kind: input.kind } }),
        db.courierDocument.create({
          data: {
            courierId: courier.id,
            kind: input.kind,
            publicId: input.publicId,
            format: input.format.toLowerCase(),
            resourceType: input.resourceType,
            fileName: input.fileName,
            uploadedAt: now(),
          },
        }),
      ]);
      return toCourier(await ownCourier(userId));
    },

    /** A short-lived link to a document, for its courier or for ops. */
    async documentLink(documentId: string, viewer: { userId: string; ops: boolean }) {
      const doc = await db.courierDocument.findUnique({
        where: { id: documentId },
        include: { courier: { select: { userId: true } } },
      });
      if (!doc || (!viewer.ops && doc.courier.userId !== viewer.userId)) {
        throw new NotFoundError('Document not found');
      }
      return documents.link(doc) satisfies DocumentLink;
    },

    async reviewDocument(
      actor: OpsActor,
      documentId: string,
      input: z.output<typeof documentReviewBody>,
    ): Promise<CourierDetail> {
      const doc = await db.courierDocument.findUnique({ where: { id: documentId } });
      if (!doc) throw new NotFoundError('Document not found');
      await db.courierDocument.update({
        where: { id: documentId },
        data: {
          status: input.status,
          reviewNote: input.status === 'rejected' ? input.note : null,
          reviewedBy: actor.name,
          reviewedAt: now(),
        },
      });
      return toCourierDetail(await courierById(doc.courierId));
    },

    async list(query: z.output<typeof listCouriersQuery>): Promise<CourierPage> {
      const cursor = query.cursor ? decodeCursor(query.cursor) : null;
      const q = query.q;
      const where: Prisma.CourierWhereInput = {
        ...(query.status?.length ? { status: { in: query.status } } : {}),
        ...(query.zoneId ? { zoneId: query.zoneId } : {}),
        ...(query.availability ? { availability: query.availability } : {}),
        ...(query.vehicle ? { vehicle: query.vehicle } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q } },
              ],
            }
          : {}),
        ...(cursor
          ? {
              AND: [
                {
                  OR: [
                    { appliedAt: { lt: cursor.appliedAt } },
                    { appliedAt: cursor.appliedAt, id: { lt: cursor.id } },
                  ],
                },
              ],
            }
          : {}),
      };
      const rows = await db.courier.findMany({
        where,
        include: withRelations,
        orderBy: [{ appliedAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      return {
        couriers: page.map(toCourierSummary),
        nextCursor: rows.length > query.limit ? encodeCursor(page.at(-1)!) : null,
      };
    },

    async detail(id: string): Promise<CourierDetail> {
      return toCourierDetail(await courierById(id));
    },

    async setOpsNotes(id: string, opsNotes: string | null): Promise<CourierDetail> {
      await courierById(id);
      await db.courier.update({ where: { id }, data: { opsNotes } });
      return toCourierDetail(await courierById(id));
    },

    /** Moves a courier along the pipeline (or out of it). */
    async transition(
      actor: OpsActor,
      id: string,
      input: z.output<typeof courierTransitionBody>,
    ): Promise<CourierDetail> {
      const courier = await courierById(id);
      const from = courier.status;
      const to = input.to;
      if (!NEXT[from].includes(to)) {
        throw new AppError(
          409,
          'BAD_TRANSITION',
          `A ${label(from)} courier can’t become ${label(to)}`,
        );
      }
      if ((to === 'rejected' || to === 'suspended') && !input.note) {
        throw new AppError(400, 'NOTE_REQUIRED', 'Say why: the courier sees this note');
      }
      const missing = missingDocuments(courier, courier.documents);
      if (to === 'documents_verified' && missing.length > 0 && !input.overrideDocuments) {
        throw new AppError(
          409,
          'DOCUMENTS_MISSING',
          'Some required documents aren’t approved yet',
          {
            missing,
          },
        );
      }
      const at = now();
      const note =
        to === 'documents_verified' && missing.length > 0
          ? [`Verified without approved: ${missing.join(', ')}`, input.note]
              .filter(Boolean)
              .join('. ')
          : input.note;

      await db.$transaction(async (tx) => {
        await tx.courier.update({
          where: { id },
          data: {
            status: to,
            statusNote: to === 'rejected' || to === 'suspended' ? input.note : null,
            ...(to === 'active' && !courier.activatedAt ? { activatedAt: at } : {}),
          },
        });
        await tx.courierStatusChange.create({
          data: {
            courierId: id,
            fromStatus: from,
            toStatus: to,
            note,
            actorId: actor.userId,
            actorName: actor.name,
          },
        });
        const out = [];
        if (to === 'active') {
          out.push(
            createEvent(
              courierActivated,
              {
                courierId: id,
                userId: courier.userId,
                zoneId: courier.zoneId,
                vehicle: courier.vehicle,
                reinstated: from === 'suspended',
              },
              meta,
            ),
          );
        }
        if (to === 'suspended') {
          // A job not yet collected goes back to dispatch; one on its way has to finish first.
          const job = await tx.delivery.findFirst({
            where: { courierId: id, status: { in: [...ACTIVE_DELIVERY_STATUSES] } },
          });
          if (job && (job.status === 'picked_up' || job.status === 'courier_at_dropoff')) {
            throw new AppError(
              409,
              'COURIER_ON_DELIVERY',
              `${courier.name} is carrying an order: suspend them once it’s delivered`,
            );
          }
          if (job)
            out.push(...(await returnToPool(tx, job, at, actor.name, 'Courier suspended')).events);
          await tx.deliveryOffer.updateMany({
            where: { courierId: id, status: 'pending' },
            data: { status: 'withdrawn', respondedAt: at },
          });
          // Off the road now, and off every shift still to come.
          const current = await tx.shiftAssignment.findFirst({
            where: { courierId: id, status: 'clocked_in' },
          });
          // Re-read: handing a job back changed their availability.
          const fresh = await tx.courier.findUniqueOrThrow({ where: { id } });
          if (current) out.push(...(await clockOut(tx, current, fresh, at, true)));
          else out.push(...(await changeAvailability(tx, fresh, 'offline', at, null)));
          await tx.shiftAssignment.updateMany({
            where: { courierId: id, status: 'scheduled' },
            data: { status: 'cancelled' },
          });
          out.push(
            createEvent(
              courierSuspended,
              { courierId: id, userId: courier.userId, reason: input.note },
              meta,
            ),
          );
        }
        if (out.length) await addToOutbox(tx, out);
      });
      events.notify();
      if (to === 'suspended') dispatch?.kick();
      return toCourierDetail(await courierById(id));
    },

    async stats(): Promise<WorkforceStats> {
      const at = now();
      const dayStart = new Date(at);
      dayStart.setUTCHours(0, 0, 0, 0);
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      const [byStatus, byAvailability, documentsToReview, shifts, onShift] = await Promise.all([
        db.courier.groupBy({ by: ['status'], _count: { _all: true } }),
        db.courier.groupBy({
          by: ['availability'],
          where: { status: 'active' },
          _count: { _all: true },
        }),
        db.courierDocument.count({ where: { status: 'pending' } }),
        db.shift.findMany({
          where: { status: 'published', startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
          select: {
            capacity: true,
            _count: { select: { assignments: { where: { status: { not: 'cancelled' } } } } },
          },
        }),
        db.shiftAssignment.count({ where: { status: 'clocked_in' } }),
      ]);
      const statusCounts = Object.fromEntries(COURIER_STATUSES.map((s) => [s, 0])) as Record<
        CourierStatus,
        number
      >;
      for (const row of byStatus) statusCounts[row.status] = row._count._all;
      const availability = { offline: 0, available: 0, on_delivery: 0, break: 0 } as Record<
        (typeof AVAILABILITIES)[number],
        number
      >;
      for (const row of byAvailability) availability[row.availability] = row._count._all;
      return {
        byStatus: statusCounts,
        byAvailability: availability,
        documentsToReview,
        shiftsToday: {
          total: shifts.length,
          underStaffed: shifts.filter((s) => s._count.assignments < s.capacity).length,
          couriersOnShift: onShift,
        },
      };
    },
  };
}

const label = (status: CourierStatus) => status.replace('_', ' ');

export type CouriersService = ReturnType<typeof createCouriersService>;
