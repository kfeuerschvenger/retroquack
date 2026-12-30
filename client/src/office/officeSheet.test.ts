import { CATALOGUE, coffeeSpeed, DIRECTIONS, WALK_SPEED } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { OFFICE_ANIMATIONS, OFFICE_FRAMES, OFFICE_PLAYBACK, OFFICE_SHEET, officeFrameArea, officeFrameIndex, poseOf } from './officeSheet.ts';
import { addSheet } from './textures.ts';

const numbers = OFFICE_FRAMES.map((_, number) => number);

describe('the frames of the sheet of the office', () => {
  it('are the ones that the office plays, each one once', () => {
    const played = OFFICE_ANIMATIONS.flatMap((animation) => DIRECTIONS.flatMap((direction) => OFFICE_PLAYBACK[animation].steps.map((step) => `${animation} ${direction} ${step}`)));
    const held = OFFICE_FRAMES.map(({ animation, direction, step }) => `${animation} ${direction} ${step}`);
    expect([...held].sort()).toEqual([...new Set(played)].sort());
  });

  it('give the number of a pose and the pose of a number', () => {
    expect(numbers.map((number) => {
      const { animation, direction, step } = poseOf(number);
      return officeFrameIndex(animation, direction, step);
    })).toEqual(numbers);
  });

  it('refuses a frame that the office never plays, and a number past the last one', () => {
    expect(() => officeFrameIndex('idle', 'down', 2)).toThrow('Unknown frame');
    expect(() => officeFrameIndex('walk', 'down', 0)).toThrow('Unknown frame');
    expect(() => poseOf(OFFICE_FRAMES.length)).toThrow('Unknown frame');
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

describe('the sheet of the office', () => {
  it('holds 88 frames in 8 columns by 11 rows, with no frame outside it or over another', () => {
    expect(numbers).toHaveLength(88);
    expect(OFFICE_SHEET).toEqual({ x: 0, y: 0, width: 8 * CATALOGUE.frame, height: 11 * CATALOGUE.frame });
    const areas = numbers.map(officeFrameArea);
    for (const { x, y, width, height } of areas) {
      expect(x + width).toBeLessThanOrEqual(OFFICE_SHEET.width);
      expect(y + height).toBeLessThanOrEqual(OFFICE_SHEET.height);
    }
    expect(new Set(areas.map(({ x, y }) => `${x},${y}`)).size).toBe(areas.length);
  });

  it('is cut into a texture whose frames are where they were painted', () => {
    const add = vi.fn();
    const scene = { textures: { addCanvas: () => ({ add }) } };
    addSheet(scene as unknown as Phaser.Scene, 'look', { width: OFFICE_SHEET.width, height: OFFICE_SHEET.height } as HTMLCanvasElement);
    const cut = add.mock.calls.map(([number, , x, y, width, height]) => [number, { x, y, width, height }]);
    expect(cut).toEqual(numbers.map((number) => [number, officeFrameArea(number)]));
  });
});
