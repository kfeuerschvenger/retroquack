import { ChaosState, OfficeRoomState, type Phase } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk, type ChaosKind } from './ChaosDesk.ts';

const KINDS: ChaosKind[] = ['redButton', 'throwable', 'duckRelease', 'coffee', 'chair', 'show'];
const GAP_MS = 500;

function desk() {
  const state = new OfficeRoomState();
  state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
  const clock = { now: 1000, phase: undefined as Phase | undefined };
  const chaos = new ChaosDesk(state, () => clock.phase, () => clock.now);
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
    expect(KINDS.filter((kind) => chaos.allowed(kind))).toEqual(['coffee', 'chair', 'show']);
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
