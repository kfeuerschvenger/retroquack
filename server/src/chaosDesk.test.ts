import { CHAOS_BEACON_MS, CHAOS_EVENT_MS, CHAOS_EVENTS, CHAOS_REST_MS, ChaosState, OfficeRoomState, type Phase } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk, type ChaosKind } from './ChaosDesk.ts';

const KINDS: ChaosKind[] = ['redButton', 'throwable', 'duckRelease', 'duckPoke', 'coffee', 'chair', 'show'];
const GAP_MS = 500;

function desk(random?: () => number) {
  const state = new OfficeRoomState();
  state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
  const clock = { now: 1000, phase: undefined as Phase | undefined };
  const chaos = new ChaosDesk(state, () => clock.phase, () => clock.now, random);
  const quiet = vi.fn();
  chaos.onQuiet(quiet);
  return { state, clock, chaos, quiet };
}

describe('the chaos desk', () => {
  it('allows everything while no retro is open and focus is off', () => {
    const { chaos } = desk();
    expect(KINDS.filter((kind) => chaos.allowed(kind))).toEqual(KINDS);
  });

  it('refuses the red button, throwables and duck releases during private writing', () => {
    const { chaos, clock } = desk();
    clock.phase = 'writing';
    expect(KINDS.filter((kind) => chaos.allowed(kind))).toEqual(['duckPoke', 'coffee', 'chair', 'show']);
  });

  it('refuses every kind in focus mode', () => {
    const { chaos } = desk();
    chaos.setFocus(true);
    expect(KINDS.filter((kind) => chaos.allowed(kind))).toEqual([]);
  });

  it('runs each hook once when focus turns on, and none when it turns off', () => {
    const { chaos, clock, quiet, state } = desk();
    const other = vi.fn();
    chaos.onQuiet(other);
    chaos.setFocus(true);
    clock.now += GAP_MS;
    chaos.setFocus(true);
    expect(quiet).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    chaos.setFocus(false);
    expect(state.chaos.focus).toBe(false);
    expect(quiet).toHaveBeenCalledTimes(1);
  });

  it('refuses a second change within the gap of the room', () => {
    const { chaos, clock, state } = desk();
    chaos.setFocus(true);
    clock.now += GAP_MS - 1;
    chaos.setFocus(false);
    expect(state.chaos.focus).toBe(true);
    clock.now += 1;
    chaos.setFocus(false);
    expect(state.chaos.focus).toBe(false);
  });

  it('ends focus at once, whatever the gap', () => {
    const { chaos, state } = desk();
    chaos.setFocus(true);
    chaos.endFocus();
    expect(state.chaos.focus).toBe(false);
    chaos.endFocus();
    expect(state.chaos.focus).toBe(false);
  });
});

/** An event from the press to its end, beacon included. */
const RUN_MS = CHAOS_BEACON_MS + CHAOS_EVENT_MS;

describe('the red button', () => {
  /** Lets the event end and the rest run out. */
  function rest(chaos: ChaosDesk, clock: { now: number }) {
    clock.now += RUN_MS;
    chaos.tick();
    clock.now += CHAOS_REST_MS;
  }

  it('starts an event that ends on the tick and then rests', () => {
    const { chaos, clock, state } = desk(() => 0);
    expect(chaos.press()).toBe(true);
    expect(state.chaos.event).toBe(CHAOS_EVENTS[0]);
    expect(state.chaos.eventEndsAt).toBe(clock.now + RUN_MS);
    clock.now += RUN_MS - 1;
    chaos.tick();
    expect(state.chaos.event).toBe(CHAOS_EVENTS[0]);
    expect(chaos.press()).toBe(false);
    clock.now += 1;
    chaos.tick();
    expect(state.chaos.event).toBe('');
    expect(state.chaos.restEndsAt).toBe(clock.now + CHAOS_REST_MS);
    clock.now += CHAOS_REST_MS - 1;
    expect(chaos.press()).toBe(false);
    clock.now += 1;
    expect(chaos.press()).toBe(true);
  });

  it.each([0, 0.5, 0.999])('never picks the same event twice in a row, with a roll of %s', (roll) => {
    const { chaos, clock, state } = desk(() => roll);
    const picked: string[] = [];
    for (let press = 0; press < 6; press += 1) {
      chaos.press();
      picked.push(state.chaos.event);
      rest(chaos, clock);
    }
    expect(picked.filter((event, index) => event === picked[index - 1])).toEqual([]);
  });

  it('can pick every event', () => {
    const picked = CHAOS_EVENTS.map((_, index) => {
      const { chaos, state } = desk(() => index / CHAOS_EVENTS.length);
      chaos.press();
      return state.chaos.event;
    });
    expect(picked).toEqual([...CHAOS_EVENTS]);
  });

  it('is refused during private writing and in focus mode', () => {
    const { chaos, clock } = desk();
    clock.phase = 'writing';
    expect(chaos.press()).toBe(false);
    clock.phase = undefined;
    chaos.setFocus(true);
    expect(chaos.press()).toBe(false);
  });

  it('loses its event when private writing starts, and rests from then', () => {
    const { chaos, clock, state } = desk();
    chaos.press();
    clock.phase = 'writing';
    clock.now += 1;
    chaos.tick();
    expect(state.chaos.event).toBe('');
    expect(state.chaos.eventEndsAt).toBe(0);
    expect(state.chaos.restEndsAt).toBe(clock.now + CHAOS_REST_MS);
  });

  it('loses its event to focus mode, and rests from then', () => {
    const { chaos, clock, state } = desk();
    chaos.press();
    chaos.setFocus(true);
    expect(state.chaos.event).toBe('');
    expect(state.chaos.eventEndsAt).toBe(0);
    expect(state.chaos.restEndsAt).toBe(clock.now + CHAOS_REST_MS);
  });
});
