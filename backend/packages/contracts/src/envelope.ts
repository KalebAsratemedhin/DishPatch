import { z } from 'zod';

/** Topic exchange every domain event is published to. Routing key = event type. */
export const EVENTS_EXCHANGE = 'dishpatch.events';

export const envelopeSchema = z.object({
  eventId: z.uuid(),
  type: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: z.iso.datetime(),
  producer: z.string().min(1),
  correlationId: z.string().optional(),
  tenantId: z.string().optional(),
  payload: z.unknown(),
});

export type EventEnvelope<TPayload = unknown, TType extends string = string> = Omit<
  z.infer<typeof envelopeSchema>,
  'payload' | 'type'
> & {
  type: TType;
  payload: TPayload;
};

export interface EventDefinition<TType extends string = string, TPayload = unknown> {
  type: TType;
  version: number;
  payload: z.ZodType<TPayload>;
}

/** Payload type of an event definition. */
export type PayloadOf<D> = D extends EventDefinition<string, infer P> ? P : never;

export function defineEvent<TType extends string, TSchema extends z.ZodType>(
  type: TType,
  version: number,
  payload: TSchema,
): EventDefinition<TType, z.infer<TSchema>> {
  return { type, version, payload: payload as z.ZodType<z.infer<TSchema>> };
}

export interface EventMeta {
  producer: string;
  correlationId?: string;
  tenantId?: string;
}

/** Builds a validated envelope ready to be written to the outbox. */
export function createEvent<TType extends string, TPayload>(
  definition: EventDefinition<TType, TPayload>,
  payload: TPayload,
  meta: EventMeta,
): EventEnvelope<TPayload, TType> {
  return {
    eventId: globalThis.crypto.randomUUID(), // Web Crypto: works in Node and browsers
    type: definition.type,
    version: definition.version,
    occurredAt: new Date().toISOString(),
    producer: meta.producer,
    correlationId: meta.correlationId,
    tenantId: meta.tenantId,
    payload: definition.payload.parse(payload),
  };
}

/** Parses an envelope of unknown shape (no payload validation). */
export function parseEnvelope(raw: unknown): EventEnvelope {
  return envelopeSchema.parse(raw) as EventEnvelope;
}

/** Parses a raw message as a specific event, validating envelope, type and payload. */
export function parseEvent<TType extends string, TPayload>(
  definition: EventDefinition<TType, TPayload>,
  raw: unknown,
): EventEnvelope<TPayload, TType> {
  const envelope = parseEnvelope(raw);
  if (envelope.type !== definition.type) {
    throw new Error(`Expected event ${definition.type}, got ${envelope.type}`);
  }
  return {
    ...envelope,
    type: definition.type,
    payload: definition.payload.parse(envelope.payload),
  };
}
