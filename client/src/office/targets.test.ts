import { describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import type { ObjectId } from '../objects/registry.ts';
import { es } from '../ui/es.ts';
import { REACH } from './reach.ts';
import { CONTACT_DISTANCE, DUCK_PATIENCE_MS, DUCK_REACH, duckTarget, objectTarget, STAND_DISTANCE } from './targets.ts';

const spot = { x: 3, y: 4 };

function use(id: ObjectId, rider = '') {
  const ride = vi.fn();
  const session = { id: 'me', facilitator: '', ride, serverNow: () => 0, rideWait: { get: () => 0 }, state: { chaos: { focus: false }, chair: { rider } } } as unknown as OfficeSession;
  const bridge = new OfficeBridge();
  const opened = vi.fn();
  bridge.on('open', opened);
  const item = { spot, open: vi.fn() };
  const face = vi.fn();
  return { target: objectTarget(id, { item, face }, { session, bridge }), item, face, ride, opened };
}

describe('an object as a thing to walk to', () => {
  it('is near within the reach of an object, and lasts as long as the walk does', () => {
    const { target } = use('cabinet');
    expect([target.reach, target.patienceMs, target.key, target.object]).toEqual([REACH, undefined, 'cabinet', 'cabinet']);
    expect(target.spot()).toBe(spot);
  });

  it('is walked right up to, and used without a step from within reach', () => {
    const { target } = use('cabinet');
    expect([target.near, target.stop]).toEqual([REACH, STAND_DISTANCE]);
    expect(STAND_DISTANCE).toBeLessThan(REACH);
  });

  it('needs contact when it is got on, even from within reach', () => {
    const { target } = use('chair');
    expect([target.reach, target.near, target.stop]).toEqual([REACH, CONTACT_DISTANCE, CONTACT_DISTANCE]);
  });

  it('turns the person to it and opens its window, which the office shows on the object', () => {
    const { target, face, opened, item } = use('cabinet');
    target.use();
    expect(face).toHaveBeenCalledOnce();
    expect(opened).toHaveBeenCalledExactlyOnceWith('cabinet');
    expect(item.open).not.toHaveBeenCalled();
  });

  it('counts it as used and runs its action, without a turn to what the person gets on', () => {
    const { target, face, item, ride } = use('chair');
    target.use();
    expect(face).not.toHaveBeenCalled();
    expect(item.open).toHaveBeenCalledOnce();
    expect(ride).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('is no longer there once somebody else takes the chair, and the rider still has theirs', () => {
    const taken = use('chair', 'other');
    expect(taken.target.spot()).toBeNull();
    expect(taken.target.ready()).toBe(false);
    expect(taken.target.why?.()).toBe(es.chair.taken);
    expect(use('chair').target.why?.()).toBeNull();
    taken.target.use();
    expect([taken.face.mock.calls.length, taken.item.open.mock.calls.length, taken.ride.mock.calls.length]).toEqual([0, 0, 0]);
    expect(use('chair', 'me').target.spot()).toBe(spot);
  });
});

describe('a duck as a thing to walk to', () => {
  it('has a wider reach and is given up after a while', () => {
    const target = duckTarget('resident', () => spot, vi.fn());
    expect([target.reach, target.patienceMs, target.key, target.object]).toEqual([DUCK_REACH, DUCK_PATIENCE_MS, 'duck:resident', undefined]);
    expect(DUCK_REACH).toBeGreaterThan(REACH * 2);
  });

  it('is poked where it is, and not at all once it is gone or cannot be poked', () => {
    const poke = vi.fn();
    let at: typeof spot | null = spot;
    const target = duckTarget('resident', () => at, poke);
    target.use();
    expect(poke).toHaveBeenCalledExactlyOnceWith(spot);
    at = null;
    expect(target.spot()).toBeNull();
    target.use();
    expect(poke).toHaveBeenCalledOnce();
  });
});
