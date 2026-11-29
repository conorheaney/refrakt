import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/engine/core/EventBus';

interface Events {
  ping: { n: number };
}

describe('EventBus', () => {
  it('calls listeners in the order they subscribed', () => {
    const bus = new EventBus<Events>();
    const order: string[] = [];
    bus.on('ping', () => order.push('a'));
    bus.on('ping', () => order.push('b'));
    bus.emit('ping', { n: 1 });
    expect(order).toEqual(['a', 'b']);
  });

  it('never skips or repeats a listener when one (un)subscribes during a dispatch', () => {
    // Review 002 Q5: unsubscribing during a dispatch made the next listener be skipped.
    const bus = new EventBus<Events>();
    const order: string[] = [];
    const offA = bus.on('ping', () => {
      order.push('a');
      offA();
      bus.on('ping', () => order.push('late'));
    });
    bus.on('ping', () => order.push('b'));
    bus.emit('ping', { n: 1 });
    expect(order).toEqual(['a', 'b']);
    // The next dispatch sees the changes.
    order.length = 0;
    bus.emit('ping', { n: 2 });
    expect(order).toEqual(['b', 'late']);
  });

  it('isolates a failing listener', () => {
    const bus = new EventBus<Events>();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: number[] = [];
    bus.on('ping', () => {
      throw new Error('broken');
    });
    bus.on('ping', ({ n }) => seen.push(n));
    bus.emit('ping', { n: 3 });
    expect(seen).toEqual([3]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
