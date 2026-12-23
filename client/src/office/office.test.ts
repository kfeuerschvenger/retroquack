import { PLAYER_START, WALL_HEIGHT, WORLD } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { applyMotion, cameraZoom, screenTop, standingOffset } from './camera.ts';
import { animationArea, frameArea, frameIndex, recolour, SHEET } from './paint.ts';
import { Track } from './Track.ts';

describe('Track', () => {
  it('draws a walk as a steady movement', () => {
    const track = new Track({ x: 0, y: 0 });
    for (let update = 1; update <= 10; update += 1) {track.push({ x: update * 7, y: 0 }, 10_000 + update * 66);}
    const positions = Array.from({ length: 30 }, (_, frame) => track.at(10_300 + frame * 10).x);
    const steps = positions.slice(1).map((x, index) => x - positions[index]);
    for (const step of steps) {expect(step).toBeCloseTo((7 / 66) * 10, 5);}
  });

  it('does not jump when someone starts walking after a rest', () => {
    const track = new Track({ x: 0, y: 0 });
    track.push({ x: 7, y: 0 }, 1000);
    track.push({ x: 14, y: 0 }, 60_000);
    expect(track.at(60_000).x).toBe(7);
    expect(track.at(60_099).x).toBeCloseTo(10.5);
    expect(track.at(61_000).x).toBe(14);
  });

  it('stays in place until the first update', () => {
    expect(new Track({ x: 5, y: 6 }).at(0)).toMatchObject({ x: 5, y: 6 });
  });
});

describe('sheets', () => {
  it('finds a frame by animation, direction and step', () => {
    expect(frameIndex('idle', 'up', 0)).toBe(0);
    expect(frameIndex('walk', 'down', 3)).toBe((4 + 2) * 9 + 3);
    expect(frameArea('walk', 'down', 3)).toEqual({ x: 192, y: 384, width: 64, height: 64 });
  });

  it('rejects a step the animation does not have', () => {
    expect(() => frameIndex('sit', 'up', 3)).toThrow('sit');
  });

  it('keeps every animation inside the sheet', () => {
    const { y, height } = animationArea('emote');
    expect(y + height).toBe(SHEET.height);
  });
});

describe('recolour', () => {
  it('maps by position, tolerates one unit, and never replaces twice', () => {
    const data = new Uint8ClampedArray([16, 17, 16, 255, 32, 32, 32, 255, 200, 0, 0, 255, 16, 16, 16, 0]);
    recolour(data, [{ from: ['#101010', '#202020'], to: ['#202020', '#303030'] }]);
    expect([...data]).toEqual([32, 32, 32, 255, 48, 48, 48, 255, 200, 0, 0, 255, 16, 16, 16, 0]);
  });
});

describe('the arrival camera', () => {
  /** Where the camera starts, as the scene places it: centred on this person, less the standing offset, and kept inside the office. */
  const view = (width: number, height: number, y = PLAYER_START.y) => {
    const zoom = cameraZoom(width, height);
    const visible = height / zoom;
    const top = Math.min(Math.max(y - standingOffset(height, zoom, y) - visible / 2, 0), WORLD.height - visible);
    return { top, bottom: top + visible };
  };

  it('keeps a whole zoom, so that every sprite pixel covers the same number of screen pixels', () => {
    expect([cameraZoom(1440, 900), cameraZoom(1280, 720), cameraZoom(1024, 768), cameraZoom(960, 640), cameraZoom(2000, 1080)]).toEqual([2, 2, 2, 1, 3]);
  });

  it.each([
    [1440, 900],
    [1280, 720],
    [1024, 768],
  ])('shows the top of the wall, with the board, from the place where people appear at %ix%i, and the floor under them', (width, height) => {
    const { top, bottom } = view(width, height);
    expect(top).toBe(0);
    expect(bottom).toBeGreaterThan(PLAYER_START.y + 80);
    expect(bottom).toBeGreaterThan(WALL_HEIGHT + 100);
  });

  it('keeps the wall in view for a person who appears a little above or below the middle of the spawn area, as far as the floor margin allows', () => {
    expect(view(1280, 720, PLAYER_START.y - 70).top).toBe(0);
    expect(view(1280, 720, PLAYER_START.y + 70).top).toBeLessThanOrEqual(30);
    expect(view(1024, 768, PLAYER_START.y + 70).top).toBeLessThanOrEqual(30);
  });

  it('puts this person below the middle of the view only as far as it takes to reach the top of the office, and never into the margin of the floor', () => {
    expect(standingOffset(720, 2, 235)).toBe(55);
    expect(standingOffset(900, 2, 235)).toBe(10);
    expect(standingOffset(720, 2, 600)).toBe(100);
    expect(standingOffset(720, 2, 100)).toBe(0);
    expect(standingOffset(300, 3, 235)).toBe(0);
  });
});

describe('a change of the setting of the animations', () => {
  it('hides the dust and makes the camera keep up at once, and undoes both', () => {
    const emitter = { setVisible: vi.fn() };
    const camera = { setLerp: vi.fn() };
    applyMotion(true, [emitter], camera);
    expect(emitter.setVisible).toHaveBeenLastCalledWith(false);
    expect(camera.setLerp).toHaveBeenLastCalledWith(1, 1);
    applyMotion(false, [emitter], camera);
    expect(emitter.setVisible).toHaveBeenLastCalledWith(true);
    expect(camera.setLerp.mock.lastCall?.[0]).toBeLessThan(1);
  });

  it('can arrive before the office is built', () => {
    expect(() => applyMotion(true, [])).not.toThrow();
  });
});

describe('what hangs from the top of the screen', () => {
  it.each([[1280, 720, 2], [1920, 1080, 2], [3840, 2160, 4], [960, 640, 1]])('stays at the top middle of a %d by %d screen at zoom %d', (width, height, zoom) => {
    const at = { x: 0, y: 0 };
    screenTop({ width, height, zoom }, at);
    // The camera draws what does not scroll zoomed around the middle of the view.
    const drawn = (value: number, size: number) => size / 2 + (value - size / 2) * zoom;
    expect([drawn(at.x, width), drawn(at.y, height)]).toEqual([width / 2, 0]);
  });
});
