import { describe, expect, it } from 'vitest';
import { createEvent, parseEvent, systemPing } from '../src/index.js';

describe('event envelope', () => {
  it('creates and parses an event round trip', () => {
    const event = createEvent(systemPing, { message: 'hello' }, { producer: 'test' });
    const parsed = parseEvent(systemPing, JSON.parse(JSON.stringify(event)));

    expect(parsed).toEqual(event);
    expect(parsed.type).toBe('system.ping');
    expect(parsed.version).toBe(1);
  });

  it('rejects an invalid payload', () => {
    expect(() => createEvent(systemPing, { message: '' }, { producer: 'test' })).toThrow();
  });

  it('rejects an event of a different type', () => {
    const event = {
      ...createEvent(systemPing, { message: 'x' }, { producer: 'test' }),
      type: 'other',
    };
    expect(() => parseEvent(systemPing, event)).toThrow(/Expected event system.ping/);
  });
});
