import { MOVE_INTERVAL_MS, PLAYER_START, WALK_SPEED, type Point } from '@retroquack/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asSession, fakeSession } from '../src/testSetup.ts';
import { ToolError } from './lib/office.ts';
import { EMOTE_CHANCE, Walker } from './lib/walker.ts';

const STEP = (WALK_SPEED * MOVE_INTERVAL_MS) / 1000;
const NEARBY: Point = { x: PLAYER_START.x + 3, y: PLAYER_START.y };
const FAR: Point = { x: PLAYER_START.x + 120, y: PLAYER_START.y };
const MAX_STEPS = 400;
const NEVER = 0.99;
const ALWAYS = 0;

/** A fake person who stands at the entry of the office. */
function standing() {
  const fake = fakeSession('walker');
  fake.room.state.people.set('walker', { ...PLAYER_START });
  return fake;
}

const sentPositions = (fake: ReturnType<typeof standing>): Point[] => fake.sent.filter(({ type }) => type === 'move').map(({ payload }) => payload as Point);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a person who walks', () => {
  it('cannot walk before the room shows them', () => {
    const fake = fakeSession('missing');
    expect(() => new Walker(asSession(fake))).toThrow(ToolError);
    expect(() => new Walker(asSession(fake))).toThrow('is not in the office yet');
  });

  it('starts where the room put them, with nowhere to go', () => {
    const walker = new Walker(asSession(standing()));
    expect(walker.where).toEqual(PLAYER_START);
    expect(walker.arrived).toBe(true);
  });

  it('advances no more than the speed that the server allows in one step, and reports the step', () => {
    const fake = standing();
    const sent: Point[] = [];
    const walker = new Walker(asSession(fake), { onSend: (position) => sent.push(position) });
    walker.goTo(FAR);
    expect(walker.arrived).toBe(false);
    walker.step();
    const moved = Math.hypot(walker.where.x - PLAYER_START.x, walker.where.y - PLAYER_START.y);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThanOrEqual(STEP + 1e-9);
    expect(sent).toEqual([walker.where]);
    expect(sentPositions(fake)).toEqual([walker.where]);
  });

  it('reaches a place that is nearer than one step in a single step, and then has arrived', () => {
    const walker = new Walker(asSession(standing()));
    walker.goTo(NEARBY);
    walker.step();
    expect(walker.where).toEqual(NEARBY);
    expect(walker.arrived).toBe(true);
  });

  it('keeps walking step by step until it gets to a far place', () => {
    const walker = new Walker(asSession(standing()));
    walker.goTo(FAR);
    let steps = 0;
    while (!walker.arrived && steps < MAX_STEPS) {
      walker.step(false);
      steps += 1;
    }
    expect(walker.arrived).toBe(true);
    expect(walker.where).toEqual(FAR);
    expect(steps).toBeGreaterThan(Math.floor(120 / STEP) - 1);
  });

  it('stays where it is without a place to go when it is told not to wander', () => {
    const fake = standing();
    const walker = new Walker(asSession(fake));
    walker.step(false);
    expect(fake.sent).toEqual([]);
    expect(walker.where).toEqual(PLAYER_START);
  });

  it('picks a new place on the floor when it wanders, and moves toward it', () => {
    const fake = standing();
    const walker = new Walker(asSession(fake));
    walker.step();
    expect(sentPositions(fake)).toHaveLength(1);
    expect(walker.where).not.toEqual(PLAYER_START);
  });

  it('goes back to the place that the room corrects it to, forgets its path, and says so', () => {
    const fake = standing();
    const corrections: number[] = [];
    const walker = new Walker(asSession(fake), { onCorrect: () => corrections.push(1) });
    walker.goTo(FAR);
    fake.receive('correct', { x: 500, y: 300 });
    expect(walker.where).toEqual({ x: 500, y: 300 });
    expect(walker.arrived).toBe(true);
    expect(corrections).toHaveLength(1);
  });

  it('accepts a correction without a listener for it', () => {
    const fake = standing();
    const walker = new Walker(asSession(fake));
    fake.receive('correct', { x: 10, y: 20 });
    expect(walker.where).toEqual({ x: 10, y: 20 });
  });

  it('reacts now and then when it is allowed to, and never when it is not', () => {
    const roll = vi.spyOn(Math, 'random');
    const reacting = standing();
    roll.mockReturnValue(ALWAYS);
    new Walker(asSession(reacting), { emotes: true }).step(false);
    expect(reacting.sent.map(({ type }) => type)).toEqual(['emote']);

    const silent = standing();
    new Walker(asSession(silent)).step(false);
    expect(silent.sent).toEqual([]);

    const calm = standing();
    roll.mockReturnValue(NEVER);
    new Walker(asSession(calm), { emotes: true }).step(false);
    expect(calm.sent).toEqual([]);
    expect(EMOTE_CHANCE).toBeCloseTo(MOVE_INTERVAL_MS / 10_000);
  });
});
