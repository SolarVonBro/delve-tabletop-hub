import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './index.js';

type TestEvents = {
  'token:moved': { id: string; x: number; y: number };
  'chat:message': { text: string };
};

describe('EventBus', () => {
  it('handles on, once, off, onAny, and unsubscribe cleanly', () => {
    const bus = new EventBus<TestEvents>();
    const received: number[] = [];
    const wildcardEvents: string[] = [];

    const unsub = bus.on('token:moved', (p) => {
      received.push(p.x);
    });
    bus.once('token:moved', (p) => {
      received.push(p.y * 10);
    });
    const unsubAny = bus.onAny((event) => {
      wildcardEvents.push(event);
    });

    expect(bus.listenerCount('token:moved')).toBe(2);
    expect(bus.listenerCount()).toBe(3);

    bus.emit('token:moved', { id: 't1', x: 5, y: 2 });
    bus.emit('token:moved', { id: 't1', x: 9, y: 3 });

    expect(received).toEqual([5, 20, 9]);
    expect(wildcardEvents).toEqual(['token:moved', 'token:moved']);

    unsub();
    unsubAny();
    expect(bus.listenerCount()).toBe(0);
  });

  it('isolates listener exceptions and supports emitAsync', async () => {
    const errors: string[] = [];
    const bus = new EventBus<TestEvents>({
      onError: (err, event) => {
        errors.push(`${event}:${err instanceof Error ? err.message : String(err)}`);
      },
    });

    const spy = vi.fn();
    bus.on('chat:message', () => {
      throw new Error('broken plugin');
    });
    bus.on('chat:message', async (p) => {
      await Promise.resolve();
      spy(p.text);
    });

    await bus.emitAsync('chat:message', { text: 'Привет' });
    expect(spy).toHaveBeenCalledWith('Привет');
    expect(errors).toEqual(['chat:message:broken plugin']);
  });
});
