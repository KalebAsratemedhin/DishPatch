import { AppError, ConflictError, NotFoundError } from '@dishpatch/common';
import {
  CANCEL_CUTOFF_HOURS,
  CLOCK_IN_EARLY_MINUTES,
  createEvent,
  shiftPublished,
  shiftStarted,
  type CourierHome,
  type CourierShift,
  type EventEnvelope,
  type Shift,
  type ShiftTemplate,
  type Zone,
  type availabilityBody,
  type generateWeekBody,
  type listShiftsQuery,
  type shiftBody,
  type shiftTemplateBody,
  type updateShiftBody,
  type zoneBody,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import { SERVICE } from '../../service.js';
import { changeAvailability, clockOut } from './availability.js';
import type { CouriersService } from './couriers.service.js';
import type { WorkforceDeps } from './deps.js';
import { toCourier, toShift, toTemplate, toZone, type ShiftWith } from './mappers.js';
import { addDays, isTimeZone, shiftWindow, weekday } from './time.js';

type Tx = Prisma.TransactionClient;
const meta = { producer: SERVICE };
const shiftInclude = {
  zone: true,
  assignments: { include: { courier: { select: { name: true } } } },
} as const;
const live = { status: { not: 'cancelled' as const } };

const HOUR = 3_600_000;
/** Clocked-in couriers are clocked out this long after their shift ends. */
export { AUTO_CLOCK_OUT_GRACE_MS } from './availability.js';
import { AUTO_CLOCK_OUT_GRACE_MS } from './availability.js';

/** Zones, shift planning, and couriers' shifts: signing up, clocking in and out, breaks. */
export function createShiftsService(
  { db, events, dispatch, now = () => new Date() }: WorkforceDeps,
  couriers: CouriersService,
) {
  async function zoneOf(zoneId: string) {
    const zone = await db.zone.findUnique({ where: { id: zoneId } });
    if (!zone) throw new NotFoundError('Zone not found');
    return zone;
  }

  async function shiftById(id: string): Promise<ShiftWith> {
    const shift = await db.shift.findUnique({ where: { id }, include: shiftInclude });
    if (!shift) throw new NotFoundError('Shift not found');
    return shift;
  }

  function checkTimeZone(timezone: string) {
    if (!isTimeZone(timezone)) throw new AppError(400, 'BAD_TIMEZONE', 'Unknown time zone');
  }

  /** Locks the shift row so capacity checks and sign-ups can't race. */
  async function lockShift(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM workforce.shifts WHERE id = ${id}::uuid FOR UPDATE`;
    const shift = await tx.shift.findUnique({
      where: { id },
      include: { assignments: { where: live } },
    });
    if (!shift) throw new NotFoundError('Shift not found');
    return shift;
  }

  /** Whether the courier already works another shift overlapping [startsAt, endsAt). */
  async function overlaps(
    tx: Tx,
    courierId: string,
    shift: { id: string; startsAt: Date; endsAt: Date },
  ) {
    const clash = await tx.shiftAssignment.findFirst({
      where: {
        courierId,
        shiftId: { not: shift.id },
        status: { in: ['scheduled', 'clocked_in'] },
        shift: {
          status: { not: 'cancelled' },
          startsAt: { lt: shift.endsAt },
          endsAt: { gt: shift.startsAt },
        },
      },
    });
    return Boolean(clash);
  }

  async function place(tx: Tx, shiftId: string, courierId: string, source: 'signup' | 'assigned') {
    const shift = await lockShift(tx, shiftId);
    if (shift.status === 'cancelled') throw new ConflictError('This shift was cancelled');
    if (shift.assignments.some((a) => a.courierId === courierId)) {
      throw new AppError(409, 'ALREADY_ON_SHIFT', 'Already on this shift');
    }
    if (shift.assignments.length >= shift.capacity) {
      throw new AppError(409, 'SHIFT_FULL', 'This shift is full');
    }
    if (await overlaps(tx, courierId, shift)) {
      throw new AppError(409, 'SHIFT_OVERLAPS', 'Overlaps another shift on the schedule');
    }
    await tx.shiftAssignment.upsert({
      where: { shiftId_courierId: { shiftId, courierId } },
      create: { shiftId, courierId, source },
      update: { status: 'scheduled', source, clockedInAt: null, clockedOutAt: null },
    });
    return shift;
  }

  function courierShift(
    shift: Prisma.ShiftGetPayload<{ include: { zone: true; assignments: true } }>,
    courierId: string,
    at: Date,
  ): CourierShift {
    const mine = shift.assignments.find(
      (a) => a.courierId === courierId && a.status !== 'cancelled',
    );
    const taken = shift.assignments.filter((a) => a.status !== 'cancelled').length;
    const clockInFrom = shift.startsAt.getTime() - CLOCK_IN_EARLY_MINUTES * 60_000;
    return {
      id: shift.id,
      zoneName: shift.zone.name,
      timezone: shift.zone.timezone,
      startsAt: shift.startsAt.toISOString(),
      endsAt: shift.endsAt.toISOString(),
      notes: shift.notes,
      assignment: mine
        ? {
            status: mine.status,
            clockedInAt: mine.clockedInAt?.toISOString() ?? null,
            clockedOutAt: mine.clockedOutAt?.toISOString() ?? null,
          }
        : null,
      spotsLeft: Math.max(0, shift.capacity - taken),
      canClockIn:
        mine?.status === 'scheduled' &&
        at.getTime() >= clockInFrom &&
        at.getTime() < shift.endsAt.getTime(),
      canCancel:
        mine?.status === 'scheduled' &&
        shift.startsAt.getTime() - at.getTime() > CANCEL_CUTOFF_HOURS * HOUR,
    };
  }

  async function activeCourier(userId: string) {
    const courier = await couriers.ownCourier(userId);
    if (courier.status !== 'active') {
      throw new AppError(403, 'COURIER_NOT_ACTIVE', 'Only active couriers can work shifts');
    }
    return courier;
  }

  return {
    // ---- Zones ------------------------------------------------------------------------------

    async zones({ activeOnly }: { activeOnly: boolean }): Promise<Zone[]> {
      const rows = await db.zone.findMany({
        where: activeOnly ? { active: true } : {},
        orderBy: [{ city: 'asc' }, { name: 'asc' }],
      });
      return rows.map(toZone);
    },

    async createZone(input: z.output<typeof zoneBody>): Promise<Zone> {
      checkTimeZone(input.timezone);
      try {
        return toZone(
          await db.zone.create({
            data: {
              name: input.name,
              city: input.city,
              centerLat: input.center.lat,
              centerLng: input.center.lng,
              radiusKm: input.radiusKm,
              timezone: input.timezone,
              active: input.active,
              surchargeMinor: input.surchargeMinor,
            },
          }),
        );
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002') {
          throw new AppError(409, 'ZONE_EXISTS', 'A zone with this name already exists');
        }
        throw err;
      }
    },

    async updateZone(id: string, input: z.output<typeof zoneBody>): Promise<Zone> {
      await zoneOf(id);
      checkTimeZone(input.timezone);
      return toZone(
        await db.zone.update({
          where: { id },
          data: {
            name: input.name,
            city: input.city,
            centerLat: input.center.lat,
            centerLng: input.center.lng,
            radiusKm: input.radiusKm,
            timezone: input.timezone,
            active: input.active,
            surchargeMinor: input.surchargeMinor,
          },
        }),
      );
    },

    // ---- Templates ----------------------------------------------------------------------------

    async templates(zoneId?: string): Promise<ShiftTemplate[]> {
      const rows = await db.shiftTemplate.findMany({
        where: zoneId ? { zoneId } : {},
        orderBy: [{ start: 'asc' }, { name: 'asc' }],
      });
      return rows.map(toTemplate);
    },

    async createTemplate(input: z.output<typeof shiftTemplateBody>): Promise<ShiftTemplate> {
      await zoneOf(input.zoneId);
      return toTemplate(
        await db.shiftTemplate.create({
          data: { ...input, weekdays: [...new Set(input.weekdays)].sort() },
        }),
      );
    },

    async updateTemplate(
      id: string,
      input: z.output<typeof shiftTemplateBody>,
    ): Promise<ShiftTemplate> {
      const existing = await db.shiftTemplate.findUnique({ where: { id } });
      if (!existing) throw new NotFoundError('Template not found');
      await zoneOf(input.zoneId);
      return toTemplate(
        await db.shiftTemplate.update({
          where: { id },
          data: { ...input, weekdays: [...new Set(input.weekdays)].sort() },
        }),
      );
    },

    async deleteTemplate(id: string): Promise<void> {
      const existing = await db.shiftTemplate.findUnique({ where: { id } });
      if (!existing) throw new NotFoundError('Template not found');
      // Shifts made from it stay (template_id becomes null).
      await db.shiftTemplate.delete({ where: { id } });
    },

    /** Draft shifts for one week from a zone's templates; ones already made are skipped. */
    async generateWeek(input: z.output<typeof generateWeekBody>): Promise<{ created: number }> {
      const zone = await zoneOf(input.zoneId);
      const templates = await db.shiftTemplate.findMany({ where: { zoneId: zone.id } });
      const at = now();
      const data = templates.flatMap((t) =>
        [0, 1, 2, 3, 4, 5, 6].flatMap((i) => {
          const date = addDays(input.weekStart, i);
          if (!t.weekdays.includes(weekday(date))) return [];
          const { startsAt, endsAt } = shiftWindow(date, t.start, t.end, zone.timezone);
          if (endsAt <= at) return [];
          return [{ zoneId: zone.id, templateId: t.id, startsAt, endsAt, capacity: t.capacity }];
        }),
      );
      const result = await db.shift.createMany({ data, skipDuplicates: true });
      return { created: result.count };
    },

    // ---- Shifts (ops) -----------------------------------------------------------------------

    async list(query: z.output<typeof listShiftsQuery>): Promise<Shift[]> {
      const rows = await db.shift.findMany({
        where: {
          ...(query.zoneId ? { zoneId: query.zoneId } : {}),
          startsAt: { lt: new Date(query.to) },
          endsAt: { gt: new Date(query.from) },
        },
        include: shiftInclude,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toShift);
    },

    async create(input: z.output<typeof shiftBody>): Promise<Shift> {
      const zone = await zoneOf(input.zoneId);
      const { startsAt, endsAt } = shiftWindow(input.date, input.start, input.end, zone.timezone);
      if (endsAt <= now()) throw new AppError(400, 'SHIFT_IN_PAST', 'This shift is already over');
      const shift = await db.shift.create({
        data: {
          zoneId: zone.id,
          startsAt,
          endsAt,
          capacity: input.capacity,
          notes: input.notes,
        },
      });
      return toShift(await shiftById(shift.id));
    },

    async update(id: string, input: z.output<typeof updateShiftBody>): Promise<Shift> {
      const shift = await shiftById(id);
      if (shift.status === 'cancelled') throw new ConflictError('This shift was cancelled');
      const { startsAt, endsAt } = shiftWindow(
        input.date,
        input.start,
        input.end,
        shift.zone.timezone,
      );
      const filled = shift.assignments.filter((a) => a.status !== 'cancelled').length;
      if (input.capacity < filled) {
        throw new AppError(409, 'CAPACITY_TOO_LOW', `${filled} couriers are already on this shift`);
      }
      if (shift.assignments.some((a) => a.status === 'clocked_in' || a.status === 'completed')) {
        if (startsAt.getTime() !== shift.startsAt.getTime()) {
          throw new ConflictError('This shift has started: its start can’t move');
        }
      }
      await db.shift.update({
        where: { id },
        data: { startsAt, endsAt, capacity: input.capacity, notes: input.notes },
      });
      return toShift(await shiftById(id));
    },

    async publish(shiftIds: string[]): Promise<{ published: number }> {
      const at = now();
      const drafts = await db.shift.findMany({
        where: { id: { in: shiftIds }, status: 'draft', endsAt: { gt: at } },
      });
      if (!drafts.length) return { published: 0 };
      await db.$transaction(async (tx) => {
        await tx.shift.updateMany({
          where: { id: { in: drafts.map((s) => s.id) } },
          data: { status: 'published', publishedAt: at },
        });
        await addToOutbox(
          tx,
          drafts.map((s) =>
            createEvent(
              shiftPublished,
              {
                shiftId: s.id,
                zoneId: s.zoneId,
                startsAt: s.startsAt.toISOString(),
                endsAt: s.endsAt.toISOString(),
                capacity: s.capacity,
              },
              meta,
            ),
          ),
        );
      });
      events.notify();
      return { published: drafts.length };
    },

    async cancel(id: string): Promise<Shift> {
      const shift = await shiftById(id);
      if (shift.assignments.some((a) => a.status === 'clocked_in')) {
        throw new AppError(409, 'SHIFT_IN_PROGRESS', 'Couriers are clocked in to this shift');
      }
      await db.$transaction([
        db.shift.update({ where: { id }, data: { status: 'cancelled' } }),
        db.shiftAssignment.updateMany({
          where: { shiftId: id, status: 'scheduled' },
          data: { status: 'cancelled' },
        }),
      ]);
      return toShift(await shiftById(id));
    },

    /** Deletes a draft nobody has been put on yet. */
    async remove(id: string): Promise<void> {
      const shift = await shiftById(id);
      if (shift.status !== 'draft' || shift.assignments.some((a) => a.status !== 'cancelled')) {
        throw new AppError(409, 'SHIFT_IN_USE', 'Cancel this shift instead');
      }
      await db.shift.delete({ where: { id } });
    },

    async assign(shiftId: string, courierId: string): Promise<Shift> {
      const courier = await db.courier.findUnique({ where: { id: courierId } });
      if (!courier) throw new NotFoundError('Courier not found');
      if (courier.status !== 'active') {
        throw new AppError(409, 'COURIER_NOT_ACTIVE', 'Only active couriers can be put on shifts');
      }
      await db.$transaction(async (tx) => {
        const shift = await place(tx, shiftId, courierId, 'assigned');
        if (shift.zoneId !== courier.zoneId) {
          throw new AppError(409, 'OTHER_ZONE', 'This courier works in another zone');
        }
        if (shift.endsAt <= now()) throw new ConflictError('This shift is over');
      });
      return toShift(await shiftById(shiftId));
    },

    async unassign(shiftId: string, courierId: string): Promise<Shift> {
      const assignment = await db.shiftAssignment.findUnique({
        where: { shiftId_courierId: { shiftId, courierId } },
      });
      if (!assignment || assignment.status === 'cancelled') {
        throw new NotFoundError('Not on this shift');
      }
      if (assignment.status !== 'scheduled') {
        throw new AppError(409, 'SHIFT_IN_PROGRESS', 'This courier has already clocked in');
      }
      await db.shiftAssignment.update({
        where: { id: assignment.id },
        data: { status: 'cancelled' },
      });
      return toShift(await shiftById(shiftId));
    },

    // ---- The courier's side -----------------------------------------------------------------

    async home(userId: string): Promise<CourierHome> {
      const courier = await couriers.ownCourier(userId);
      const at = now();
      if (courier.status !== 'active') {
        return { courier: toCourier(courier), current: null, upcoming: [], open: [] };
      }
      const include = { zone: true, assignments: true } as const;
      const [mine, open] = await Promise.all([
        db.shift.findMany({
          where: {
            status: 'published',
            endsAt: { gt: at },
            assignments: {
              some: { courierId: courier.id, status: { in: ['scheduled', 'clocked_in'] } },
            },
          },
          include,
          orderBy: { startsAt: 'asc' },
          take: 20,
        }),
        db.shift.findMany({
          where: {
            status: 'published',
            zoneId: courier.zoneId,
            startsAt: { gt: at, lt: new Date(at.getTime() + 7 * 24 * HOUR) },
            assignments: { none: { courierId: courier.id, status: { not: 'cancelled' } } },
          },
          include,
          orderBy: { startsAt: 'asc' },
          take: 50,
        }),
      ]);
      const shifts = mine.map((s) => courierShift(s, courier.id, at));
      return {
        courier: toCourier(courier),
        current: shifts.find((s) => s.assignment?.status === 'clocked_in') ?? null,
        upcoming: shifts.filter((s) => s.assignment?.status === 'scheduled'),
        open: open.map((s) => courierShift(s, courier.id, at)).filter((s) => s.spotsLeft > 0),
      };
    },

    async signUp(userId: string, shiftId: string): Promise<CourierHome> {
      const courier = await activeCourier(userId);
      await db.$transaction(async (tx) => {
        const shift = await place(tx, shiftId, courier.id, 'signup');
        if (shift.status !== 'published' || shift.zoneId !== courier.zoneId) {
          throw new NotFoundError('Shift not found');
        }
        if (shift.startsAt <= now()) throw new ConflictError('This shift has already started');
      });
      return this.home(userId);
    },

    async drop(userId: string, shiftId: string): Promise<CourierHome> {
      const courier = await couriers.ownCourier(userId);
      const assignment = await db.shiftAssignment.findUnique({
        where: { shiftId_courierId: { shiftId, courierId: courier.id } },
        include: { shift: true },
      });
      if (!assignment || assignment.status !== 'scheduled')
        throw new NotFoundError('Not on this shift');
      if (assignment.shift.startsAt.getTime() - now().getTime() <= CANCEL_CUTOFF_HOURS * HOUR) {
        throw new AppError(
          409,
          'TOO_LATE_TO_DROP',
          `Shifts can be dropped up to ${CANCEL_CUTOFF_HOURS} hours before. Contact ops.`,
        );
      }
      await db.shiftAssignment.update({
        where: { id: assignment.id },
        data: { status: 'cancelled' },
      });
      return this.home(userId);
    },

    async clockIn(userId: string, shiftId: string): Promise<CourierHome> {
      const courier = await activeCourier(userId);
      const at = now();
      await db.$transaction(async (tx) => {
        const assignment = await tx.shiftAssignment.findUnique({
          where: { shiftId_courierId: { shiftId, courierId: courier.id } },
          include: { shift: { include: { zone: true } } },
        });
        if (
          !assignment ||
          assignment.status === 'cancelled' ||
          assignment.shift.status !== 'published'
        ) {
          throw new NotFoundError('You’re not on this shift');
        }
        if (assignment.status !== 'scheduled') {
          throw new AppError(409, 'ALREADY_CLOCKED_IN', 'You’ve already clocked in to this shift');
        }
        const opens = assignment.shift.startsAt.getTime() - CLOCK_IN_EARLY_MINUTES * 60_000;
        if (at.getTime() < opens) {
          throw new AppError(
            409,
            'TOO_EARLY',
            `Clock-in opens ${CLOCK_IN_EARLY_MINUTES} minutes before the shift`,
          );
        }
        if (at >= assignment.shift.endsAt)
          throw new AppError(409, 'SHIFT_OVER', 'This shift is over');
        const other = await tx.shiftAssignment.findFirst({
          where: { courierId: courier.id, status: 'clocked_in' },
        });
        if (other)
          throw new AppError(409, 'ALREADY_CLOCKED_IN', 'Clock out of your other shift first');

        await tx.shiftAssignment.update({
          where: { id: assignment.id },
          data: { status: 'clocked_in', clockedInAt: at },
        });
        await addToOutbox(tx, [
          createEvent(
            shiftStarted,
            {
              shiftId,
              courierId: courier.id,
              zoneId: assignment.shift.zoneId,
              zoneName: assignment.shift.zone.name,
              zoneTimezone: assignment.shift.zone.timezone,
              at: at.toISOString(),
            },
            meta,
          ),
          ...(await changeAvailability(tx, courier, 'available', at, shiftId)),
        ]);
      });
      events.notify();
      dispatch?.kick();
      return this.home(userId);
    },

    async clockOut(userId: string): Promise<CourierHome> {
      const courier = await couriers.ownCourier(userId);
      if (courier.availability === 'on_delivery') {
        throw new AppError(409, 'ON_DELIVERY', 'Finish your delivery before clocking out');
      }
      await db.$transaction(async (tx) => {
        const current = await tx.shiftAssignment.findFirst({
          where: { courierId: courier.id, status: 'clocked_in' },
        });
        if (!current) throw new AppError(409, 'NOT_CLOCKED_IN', 'You aren’t clocked in');
        await addToOutbox(tx, await clockOut(tx, current, courier, now(), false));
      });
      events.notify();
      return this.home(userId);
    },

    /** Breaks while clocked in. */
    async setAvailability(
      userId: string,
      input: z.output<typeof availabilityBody>,
    ): Promise<CourierHome> {
      const courier = await activeCourier(userId);
      if (courier.availability === 'offline') {
        throw new AppError(409, 'NOT_CLOCKED_IN', 'Clock in to a shift first');
      }
      if (courier.availability === 'on_delivery') {
        throw new AppError(409, 'ON_DELIVERY', 'Finish your delivery first');
      }
      await db.$transaction(async (tx) => {
        const current = await tx.shiftAssignment.findFirst({
          where: { courierId: courier.id, status: 'clocked_in' },
        });
        const out: EventEnvelope[] = await changeAvailability(
          tx,
          courier,
          input.availability,
          now(),
          current?.shiftId ?? null,
        );
        if (out.length) await addToOutbox(tx, out);
      });
      events.notify();
      dispatch?.kick();
      return this.home(userId);
    },

    /**
     * Housekeeping, run every minute: clocks out couriers whose shift ended a while ago and marks
     * scheduled couriers who never clocked in as no-shows.
     */
    async sweep(): Promise<{ clockedOut: number; noShows: number }> {
      const at = now();
      const stale = await db.shiftAssignment.findMany({
        where: {
          status: 'clocked_in',
          shift: { endsAt: { lt: new Date(at.getTime() - AUTO_CLOCK_OUT_GRACE_MS) } },
        },
        include: { courier: true, shift: true },
        take: 200,
      });
      let clockedOut = 0;
      for (const assignment of stale) {
        // Someone mid-delivery stays on until the delivery ends (Phase 5).
        if (assignment.courier.availability === 'on_delivery') continue;
        await db.$transaction(async (tx) => {
          await addToOutbox(
            tx,
            await clockOut(tx, assignment, assignment.courier, assignment.shift.endsAt, true),
          );
        });
        clockedOut += 1;
      }
      const noShows = await db.shiftAssignment.updateMany({
        where: { status: 'scheduled', shift: { endsAt: { lt: at } } },
        data: { status: 'no_show' },
      });
      if (clockedOut) events.notify();
      return { clockedOut, noShows: noShows.count };
    },
  };
}

export type ShiftsService = ReturnType<typeof createShiftsService>;
