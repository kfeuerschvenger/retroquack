import { DIRECTIONS } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { BEAM_LENGTH, beamLight, FACING_ANGLE, GLOW_RADIUS, glowLight, helmetAt, lampAt } from './headlamp.ts';
import { OFFICE_PLAYBACK, officeFrameIndex, type OfficeAnimation } from './officeSheet.ts';

/** The place at a distance from the lamp, straight ahead of the way faced, turned by an angle. */
const at = (direction: (typeof DIRECTIONS)[number], distance: number, turn = 0) =>
  beamLight(Math.cos(FACING_ANGLE[direction] + turn) * distance, Math.sin(FACING_ANGLE[direction] + turn) * distance, direction);

describe('the beam of a headlamp', () => {
  it.each(DIRECTIONS)('goes the way that is faced, %s', (direction) => {
    expect(at(direction, BEAM_LENGTH / 2)).toBe(1);
    expect(at(direction, BEAM_LENGTH / 2, Math.PI)).toBe(0);
    expect(at(direction, BEAM_LENGTH / 2, Math.PI / 2)).toBe(0);
  });

  it.each(DIRECTIONS)('fades towards its end and its sides, facing %s', (direction) => {
    expect(at(direction, BEAM_LENGTH * 0.8)).toBeGreaterThan(at(direction, BEAM_LENGTH * 0.95));
    expect(at(direction, BEAM_LENGTH)).toBe(0);
    const side = at(direction, BEAM_LENGTH / 2, Math.PI / 8);
    expect(side).toBeGreaterThan(0);
    expect(side).toBeLessThan(1);
  });

  it('spills a little around the lamp, which lights the side of the face that it is on', () => {
    expect(beamLight(-24, 4, 'left')).toBeGreaterThan(beamLight(24, 4, 'left'));
  });

  it('gives a duck only a faint glow', () => {
    expect(glowLight(0, 0)).toBeLessThan(1);
    expect(glowLight(0, 0)).toBeGreaterThan(0);
    expect(glowLight(GLOW_RADIUS, 0)).toBe(0);
  });
});

describe('the helmet', () => {
  const FEET = { x: 100, y: 200 };
  const top = (animation: OfficeAnimation, direction: (typeof DIRECTIONS)[number], step: number) => helmetAt(FEET, officeFrameIndex(animation, direction, step));

  it('sits over the head of a standing character', () => {
    expect(top('idle', 'down', 0)).toEqual({ x: 100, y: 151 });
  });

  it('bobs with the head while standing and walking', () => {
    expect(top('idle', 'left', 1).y).toBe(150);
    expect([1, 3, 5, 7].map((step) => top('walk', 'left', step).y)).toEqual([152, 151, 152, 151]);
    expect([1, 3, 5, 7].map((step) => top('walk', 'down', step).y)).toEqual([151, 152, 151, 152]);
    expect([1, 3].map((step) => top('walk', 'up', step).y)).toEqual([150, 151]);
  });

  describe('of somebody who runs', () => {
    const cycle = (direction: (typeof DIRECTIONS)[number]) => OFFICE_PLAYBACK.run.steps.map((step) => top('run', direction, step));
    /** Where the helmet goes in the four frames of a step, as offsets from the standing place, twice over. */
    const twice = (offsets: readonly (readonly [number, number])[]) => [...offsets, ...offsets].map(([x, y]) => ({ x: 100 + x, y: 151 + y }));

    it('leans ahead with the head and bounces with it from a side', () => {
      expect(cycle('left')).toEqual(twice([[-2, 1], [-2, 2], [-2, 1], [-2, -1]]));
      expect(cycle('right')).toEqual(twice([[2, 1], [2, 2], [2, 1], [2, -1]]));
    });

    it('bounces without leaning from the front and the back', () => {
      expect(cycle('down')).toEqual(twice([[0, 1], [0, 2], [0, 1], [0, -1]]));
      expect(cycle('up')).toEqual(twice([[0, -1], [0, 0], [0, -1], [0, -3]]));
    });
  });

  it.each(DIRECTIONS)('stays over the still head through every step of a flap, facing %s', (direction) => {
    for (const step of OFFICE_PLAYBACK.flap.steps) {expect(top('flap', direction, step)).toEqual(top('idle', direction, 0));}
  });

  it('follows the head that leans in a wave', () => {
    expect(top('emote', 'left', 2)).toEqual({ x: 106, y: 149 });
    expect(top('emote', 'right', 2)).toEqual({ x: 94, y: 149 });
    expect(top('emote', 'down', 2)).toEqual({ x: 100, y: 149 });
  });

  it('follows the head of somebody who sits on the chair', () => {
    expect(top('sit', 'left', 2)).toEqual({ x: 97, y: 151 });
    expect(top('sit', 'right', 2)).toEqual({ x: 103, y: 151 });
    expect(top('sit', 'down', 2)).toEqual({ x: 100, y: 149 });
  });

  it('shines from its lamp, at the height of the forehead and on the side that is faced', () => {
    const lamp = (direction: (typeof DIRECTIONS)[number]) => lampAt(FEET, officeFrameIndex('idle', direction, 0));
    expect(lamp('left').x).toBeLessThan(FEET.x);
    expect(lamp('right').x).toBeGreaterThan(FEET.x);
    expect(lamp('down')).toEqual({ x: 100, y: 160 });
    expect(lamp('up').y).toBeLessThan(lamp('down').y);
  });
});
