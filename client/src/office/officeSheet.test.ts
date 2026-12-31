import { CATALOGUE, coffeeSpeed, DEFAULT_LOOK, DIRECTIONS, WALK_SPEED } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { FLIGHT_PACE, hasWings, OFFICE_ANIMATIONS, OFFICE_PLAYBACK, officeAnimations, officeFrameArea, officeFrameIndex, officeFrames, officeGlanceIndex, officeSheetArea, poseOf } from './officeSheet.ts';
import { addSheet } from './textures.ts';

const numbers = officeFrames(true).map((_, number) => number);
const grounded = numbers.slice(0, officeFrames(false).length);

describe('the frames of the sheet of the office', () => {
  it('are the ones that the office plays, each one once', () => {
    const played = OFFICE_ANIMATIONS.flatMap((animation) => DIRECTIONS.flatMap((direction) => OFFICE_PLAYBACK[animation].steps.map((step) => `${animation} ${direction} ${step}`)));
    const held = officeFrames(true).filter(({ body }) => !body).map(({ animation, direction, step }) => `${animation} ${direction} ${step}`);
    expect([...held].sort()).toEqual([...new Set(played)].sort());
  });

  it('give the number of a pose and the pose of a number', () => {
    expect(numbers.map((number) => {
      const { animation, direction, step, body } = poseOf(number);
      return body ? officeGlanceIndex(body, direction) : officeFrameIndex(animation, direction, step);
    })).toEqual(numbers);
  });

  it('refuses a frame that the office never plays, and a number past the last one', () => {
    expect(() => officeFrameIndex('idle', 'down', 2)).toThrow('Unknown frame');
    expect(() => officeFrameIndex('walk', 'down', 0)).toThrow('Unknown frame');
    expect(() => poseOf(numbers.length)).toThrow('Unknown frame');
  });
});

describe('the run', () => {
  it('is every frame of its row, with no standing one', () => {
    expect(OFFICE_PLAYBACK.run.steps).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('goes 7 pixels of floor for each frame at the speed of 2 and of 3 cups, so that the planted foot stays put', () => {
    for (const cups of [2, 3]) {expect((WALK_SPEED * coffeeSpeed(cups)) / OFFICE_PLAYBACK.run.frameRate).toBe(7);}
  });
});

const wearing = (piece: string) => ({ ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, extra: { piece, dye: 'light' } } });

describe('the flap', () => {
  it.each(['wings', 'bat_wings'])('belongs to whoever wears %s', (piece) => {
    expect(hasWings(wearing(piece))).toBe(true);
  });

  it('belongs to nobody else', () => {
    expect(hasWings(DEFAULT_LOOK)).toBe(false);
    expect(hasWings(wearing('tail'))).toBe(false);
    expect(officeAnimations(false)).toEqual(['idle', 'walk', 'run', 'emote', 'sit']);
    expect(officeAnimations(true)).toEqual([...officeAnimations(false), 'flap']);
    expect(officeFrames(false).map(({ animation }) => animation)).not.toContain('flap');
  });

  it('comes last, so that every other frame keeps its number', () => {
    expect(officeFrames(true).slice(0, grounded.length)).toEqual(officeFrames(false));
    expect(officeFrames(true).slice(grounded.length).map(({ animation, direction, step }) => `${animation} ${direction} ${step}`))
      .toEqual(DIRECTIONS.flatMap((direction) => [0, 1, 2, 3].map((step) => `flap ${direction} ${step}`)));
  });

  it('goes down in a step for each pose and comes back with holds, at 8 frames a second hovering and 14 going somewhere', () => {
    expect(OFFICE_PLAYBACK.flap.steps).toEqual([0, 0, 1, 2, 3, 3]);
    expect(OFFICE_PLAYBACK.flap.frameRate).toBe(8);
    expect(OFFICE_PLAYBACK.flap.frameRate * FLIGHT_PACE).toBe(14);
  });
});

describe('the sheet of the office', () => {
  it.each([
    [false, 92, 12],
    [true, 108, 14],
  ])('holds its frames in 8 columns, with no frame outside it or over another (wings: %s)', (winged, count, rows) => {
    const sheet = officeSheetArea(winged);
    expect(officeFrames(winged)).toHaveLength(count);
    expect(sheet).toEqual({ x: 0, y: 0, width: 8 * CATALOGUE.frame, height: rows * CATALOGUE.frame });
    const areas = officeFrames(winged).map((_, number) => officeFrameArea(number));
    for (const { x, y, width, height } of areas) {
      expect(x + width).toBeLessThanOrEqual(sheet.width);
      expect(y + height).toBeLessThanOrEqual(sheet.height);
    }
    expect(new Set(areas.map(({ x, y }) => `${x},${y}`)).size).toBe(areas.length);
  });

  it('is cut into a texture whose frames are where they were painted', () => {
    const add = vi.fn();
    const scene = { textures: { addCanvas: () => ({ add }) } };
    const { width, height: tall } = officeSheetArea(true);
    addSheet(scene as unknown as Phaser.Scene, 'look', { width, height: tall } as HTMLCanvasElement);
    const cut = add.mock.calls.map(([number, , x, y, width, height]) => [number, { x, y, width, height }]);
    // The last row is not full, and its empty cells are cut as well.
    expect(cut.slice(0, numbers.length)).toEqual(numbers.map((number) => [number, officeFrameArea(number)]));
  });
});

describe('a glance', () => {
  const glances = officeFrames(false).filter(({ body }) => body);

  it('turns a head to each side over a body that looks down, and to the front over one that looks to a side', () => {
    expect(glances.map(({ body, direction }) => `${body} ${direction}`)).toEqual(['left down', 'down left', 'down right', 'right down']);
  });

  it('refuses one that nobody makes', () => {
    expect(() => officeGlanceIndex('up', 'left')).toThrow('Unknown glance');
  });
});
