import { CHAOS_BEACON_MS, CHAOS_EVENT_MS } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { beaconAngle, beaconDrop, beaconElapsed, discoStep, eventView, floatHeight, lampScale, type EventView } from './eventView.ts';

const END = 100_000;
const START = END - CHAOS_EVENT_MS;
const running = (event: string) => ({ event, eventEndsAt: END });
/** Every moment of an event, a tenth of a second apart. */
const moments = (event: EventView['event']) => Array.from({ length: CHAOS_EVENT_MS / 100 }, (_, index) => ({ event, elapsedMs: index * 100 }));

describe('the view of an event', () => {
  it('counts from the start of the event, so that who joins late is at the same moment', () => {
    expect(eventView(running('disco'), START)).toEqual({ event: 'disco', elapsedMs: 0 });
    expect(eventView(running('disco'), START + 7500)).toEqual({ event: 'disco', elapsedMs: 7500 });
  });

  it('is none without an event, after its end, for an unknown one or before the chaos arrives', () => {
    expect(eventView(running(''), START)).toBeNull();
    expect(eventView(running('disco'), END)).toBeNull();
    expect(eventView(running('earthquake'), START)).toBeNull();
    expect(eventView(undefined, START)).toBeNull();
  });

  it('changes the colours of the disco less than three times a second', () => {
    const steps = new Set(moments('disco').map((view) => discoStep(view)));
    expect(steps.size / (CHAOS_EVENT_MS / 1000)).toBeLessThan(3);
    expect(steps.size).toBeGreaterThan(1);
  });

  it('flickers the lights of a blackout, and keeps them still with reduced motion', () => {
    expect(new Set(moments('blackout').map((view) => lampScale(view, false))).size).toBe(3);
    expect(new Set(moments('blackout').map((view) => lampScale(view, true))).size).toBe(1);
  });
});

describe('the beacon', () => {
  const FIRST = START - CHAOS_BEACON_MS;

  it('announces the event before it starts, at the same moment for who joins late', () => {
    expect(beaconElapsed(running('disco'), FIRST)).toBe(0);
    expect(beaconElapsed(running('disco'), FIRST + 1200)).toBe(1200);
    expect(eventView(running('disco'), START - 1)).toBeNull();
    expect(beaconElapsed(running('disco'), START)).toBeNull();
  });

  it('never counts back from a clock that runs early, and is none without an event', () => {
    expect(beaconElapsed(running('disco'), FIRST - 500)).toBe(0);
    expect(beaconElapsed(running(''), FIRST)).toBeNull();
    expect(beaconElapsed(undefined, FIRST)).toBeNull();
  });

  it('comes down, stays and goes back up', () => {
    expect([0, 250, 500, CHAOS_BEACON_MS / 2, CHAOS_BEACON_MS - 250, CHAOS_BEACON_MS].map((at) => beaconDrop(at, false))).toEqual([0, 0.5, 1, 1, 0.5, 0]);
  });

  it('turns its beams once a second, and is down and still with reduced motion', () => {
    expect(beaconAngle(250, false)).toBeCloseTo(Math.PI / 2);
    expect(beaconAngle(1250, false)).toBeCloseTo(Math.PI / 2);
    expect(beaconAngle(250, true)).toBeNull();
    expect(beaconDrop(0, true)).toBe(1);
  });
});

describe('low gravity', () => {
  it('floats and bobs over the floor', () => {
    const heights = moments('lowGravity').map((view) => floatHeight(view, false));
    expect(Math.min(...heights)).toBeGreaterThan(0);
    expect(new Set(heights).size).toBeGreaterThan(1);
  });

  it('floats at one height with reduced motion', () => {
    const heights = moments('lowGravity').map((view) => floatHeight(view, true));
    expect(new Set(heights).size).toBe(1);
    expect(heights[0]).toBeGreaterThan(0);
  });

  it('leaves everybody on the floor otherwise', () => {
    expect(floatHeight(null, false)).toBe(0);
    expect(floatHeight({ event: 'disco', elapsedMs: 0 }, true)).toBe(0);
  });
});
