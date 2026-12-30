import { CHAOS_EVENT_MS, DUCK_RAIN_COUNT, DUCK_RAIN_SETTLE_MS } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { arrivalPose, dropHeight, fallDelay, LEAVE_MS, leaveAlpha, rainIsFalling, landsBetween } from './duckRain.ts';

const END = 100_000;
const START = END - CHAOS_EVENT_MS;
const synced = (now: number) => ({ clockSynced: true, serverNow: () => now });

describe('a duck rain', () => {
  it('is falling only as it starts, so that who joins late finds the ducks on the floor', () => {
    const rain = { event: 'duckRain', eventEndsAt: END };
    expect(rainIsFalling(rain, synced(START + 100))).toBe(true);
    expect(rainIsFalling(rain, synced(START + DUCK_RAIN_SETTLE_MS))).toBe(false);
    expect(rainIsFalling({ event: 'disco', eventEndsAt: END }, synced(START))).toBe(false);
    expect(rainIsFalling(undefined, synced(START))).toBe(false);
  });

  it('counts the ducks as landed until the clock of the server is known, however slow the clock of the browser runs', () => {
    expect(rainIsFalling({ event: 'duckRain', eventEndsAt: END }, { clockSynced: false, serverNow: () => START - 60_000 })).toBe(false);
  });

  it('drops a duck from over the view, faster as it goes, with one bounce', () => {
    const arrival = { since: 1000, style: 'fall' } as const;
    expect(dropHeight(400, 100)).toBe(340);
    expect(dropHeight(110, 300)).toBe(120);
    expect(arrivalPose(arrival, 999, 300)).toEqual({ lift: 0, alpha: 0 });
    expect([0, 250, 500, 625, 750, 5000].map((age) => arrivalPose(arrival, 1000 + age, 300).lift)).toEqual([300, 225, 0, 10, 0, 0]);
  });

  it('fades a duck in where it lands with reduced motion', () => {
    const arrival = { since: 0, style: 'fade' } as const;
    expect([0, 300, 900].map((time) => arrivalPose(arrival, time, 300))).toEqual([{ lift: 0, alpha: 0 }, { lift: 0, alpha: 0.5 }, { lift: 0, alpha: 1 }]);
  });

  it('lands the last duck before the ducks start to wander', () => {
    const last = arrivalPose({ since: fallDelay(DUCK_RAIN_COUNT - 1), style: 'fall' }, DUCK_RAIN_SETTLE_MS, 500);
    expect(last).toEqual({ lift: 0, alpha: 1 });
  });

  it('fades a duck out when it leaves', () => {
    expect([leaveAlpha(null, 50), leaveAlpha(0, LEAVE_MS / 2), leaveAlpha(0, LEAVE_MS * 2)]).toEqual([1, 0.5, 0]);
  });
});

describe('the landing of a rain duck', () => {
  const fall = { since: 1000, style: 'fall' as const };

  it('is the frame in which the fall ends', () => {
    expect(landsBetween(fall, 1484, 1500)).toBe(true);
    expect(landsBetween(fall, 1400, 1416)).toBe(false);
    expect(landsBetween(fall, 1500, 1516)).toBe(false);
  });

  it('is none for a fade, for a duck that did not arrive, nor after a hidden tab', () => {
    expect(landsBetween({ since: 1000, style: 'fade' }, 1484, 1500)).toBe(false);
    expect(landsBetween(null, 1484, 1500)).toBe(false);
    expect(landsBetween(fall, 900, 30_000)).toBe(false);
  });
});
