import { describe, expect, it } from 'vitest';
import { Throttles } from './Throttles.ts';

function clock() {
  let now = 1000;
  return { now: () => now, advance: (ms: number) => void (now += ms) };
}

describe('the throttles', () => {
  it('lets the first action through and holds the next one for the interval', () => {
    const time = clock();
    const throttles = new Throttles(time.now);
    throttles.join('ana');
    const edit = throttles.limit('edit', 250);
    expect(edit.take('ana')).toBe(true);
    expect(edit.take('ana')).toBe(false);
    time.advance(249);
    expect(edit.take('ana')).toBe(false);
    time.advance(1);
    expect(edit.take('ana')).toBe(true);
  });

  it('counts each connection and each key apart', () => {
    const time = clock();
    const throttles = new Throttles(time.now);
    throttles.join('ana');
    throttles.join('luis');
    const edit = throttles.limit('edit', 250);
    const move = throttles.limit('move', 100);
    expect(edit.take('ana')).toBe(true);
    expect(edit.take('luis')).toBe(true);
    expect(move.take('ana')).toBe(true);
  });

  it('shares one wait between two throttles that name the same key', () => {
    const throttles = new Throttles(clock().now);
    throttles.join('ana');
    const first = throttles.limit('edit', 250);
    const second = throttles.limit('edit', 250);
    expect(first.take('ana')).toBe(true);
    expect(second.take('ana')).toBe(false);
  });

  it('refuses the same key with another interval', () => {
    const throttles = new Throttles(clock().now);
    throttles.limit('edit', 250);
    expect(() => throttles.limit('edit', 100)).toThrow();
  });

  it('never lets through a connection that is not in the room, and forgets one that left', () => {
    const throttles = new Throttles(clock().now);
    const edit = throttles.limit('edit', 250);
    expect(edit.take('ghost')).toBe(false);
    throttles.join('ana');
    expect(edit.take('ana')).toBe(true);
    throttles.leave('ana');
    expect(edit.take('ana')).toBe(false);
    throttles.join('ana');
    expect(edit.take('ana')).toBe(true);
  });

  it('spends the wait only when asked, so a request refused for another reason costs nothing', () => {
    const throttles = new Throttles(clock().now);
    throttles.join('ana');
    const feedback = throttles.limit('feedback', 30_000);
    expect(feedback.ready('ana')).toBe(true);
    expect(feedback.ready('ana')).toBe(true);
    feedback.spend('ana');
    expect(feedback.ready('ana')).toBe(false);
  });
});
