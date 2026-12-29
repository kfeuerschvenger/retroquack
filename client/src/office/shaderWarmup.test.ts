import Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { warmShaders } from './shaderWarmup.ts';

vi.mock('phaser', () => ({
  default: {
    Scenes: { Events: { UPDATE: 'update', SHUTDOWN: 'shutdown', DESTROY: 'destroy' } },
    Renderer: { WebGL: { WebGLRenderer: class {} } },
  },
}));

/** The events of a scene, with `once` listeners that `off` also removes. */
function fakeEvents() {
  const listeners: { event: string; listener: () => void; once: boolean }[] = [];
  const off = (event: string, listener: () => void) => {
    const index = listeners.findIndex((entry) => entry.event === event && entry.listener === listener);
    if (index >= 0) {listeners.splice(index, 1);}
  };
  return {
    on: (event: string, listener: () => void) => listeners.push({ event, listener, once: false }),
    once: (event: string, listener: () => void) => listeners.push({ event, listener, once: true }),
    off,
    emit: (event: string) => {
      for (const entry of listeners.filter((candidate) => candidate.event === event)) {
        if (entry.once) {off(entry.event, entry.listener);}
        entry.listener();
      }
    },
    count: () => listeners.length,
  };
}

interface Office {
  /** How many textures the renderer puts in one batch. */
  limit?: number;
  loaded?: string[];
  canvas?: boolean;
}

/** A scene with nothing to add to the screen, whose picture records what each render drew. */
function fakeScene({ limit = 3, loaded = ['floor', 'wall', 'desk', 'mug'], canvas = false }: Office = {}) {
  let queued: string[] = [];
  const renders: string[][] = [];
  const queue = (command: string) => () => queued.push(command);
  const picture = {
    fill: queue('fill'),
    draw: queue('shape'),
    repeat: (key: string) => queued.push(`tile ${key}`),
    stamp: (key: string) => queued.push(key),
    render: () => {
      renders.push(queued);
      queued = [];
    },
  };
  const shape = { lineStyle: () => shape, strokeCircle: () => shape, destroy: vi.fn() };
  const textures = { addDynamicTexture: vi.fn(() => picture), exists: (key: string) => loaded.includes(key), remove: vi.fn() };
  const renderer = Object.assign(canvas ? {} : new Phaser.Renderer.WebGL.WebGLRenderer({} as Phaser.Game), { contextLost: false, renderNodes: { maxParallelTextureUnits: limit } });
  const make = { graphics: vi.fn(() => shape) };
  const events = fakeEvents();
  const scene = { renderer, textures, events, make } as unknown as Phaser.Scene;
  const frames = (count: number) => {
    for (let frame = 0; frame < count; frame += 1) {events.emit('update');}
  };
  return { scene, renderer, textures, events, make, shape, renders, frames };
}

const KEYS = ['floor', 'wall', 'desk', 'mug'];
/** More frames than any warm-up of these tests needs. */
const ALL = 100;

describe('the warm-up of the shaders', () => {
  it('draws every kind once, the shape first, with every number of textures up to the limit of a batch', () => {
    const { scene, renders, frames } = fakeScene();
    warmShaders(scene, KEYS);
    expect(renders).toEqual([]);
    frames(ALL);
    expect(renders).toEqual([['shape'], ['fill'], ['tile floor'], ['floor'], ['floor', 'wall'], ['floor', 'wall', 'desk']]);
  });

  it('leaves frames without a draw between two draws', () => {
    const { scene, renders, frames } = fakeScene();
    warmShaders(scene, KEYS);
    frames(1);
    expect(renders).toHaveLength(1);
    frames(3);
    expect(renders).toHaveLength(1);
    frames(1);
    expect(renders).toHaveLength(2);
  });

  it('counts only the textures that are loaded, each of them once', () => {
    const { scene, renders, frames } = fakeScene({ limit: 16, loaded: ['wall', 'mug'] });
    warmShaders(scene, ['floor', 'wall', 'wall', 'mug']);
    frames(ALL);
    expect(renders.slice(2)).toEqual([['tile wall'], ['wall'], ['wall', 'mug']]);
  });

  it('still draws the fill and the shape without any texture', () => {
    const { scene, renders, frames, textures } = fakeScene({ loaded: [] });
    warmShaders(scene, KEYS);
    frames(ALL);
    expect(renders).toEqual([['shape'], ['fill']]);
    expect(textures.remove).toHaveBeenCalledOnce();
  });

  it('lets go of what it made after the last kind', () => {
    const { scene, textures, shape, events, make, frames } = fakeScene();
    warmShaders(scene, KEYS);
    // The shape is not put on the screen.
    expect(make.graphics).toHaveBeenCalledWith({}, false);
    frames(20);
    expect(textures.remove).not.toHaveBeenCalled();
    frames(1);
    expect(textures.remove).toHaveBeenCalledExactlyOnceWith('shader-warmup');
    expect(shape.destroy).toHaveBeenCalledOnce();
    expect(events.count()).toBe(0);
  });

  it.each(['shutdown', 'destroy'])('stops and lets go when the scene closes in the middle, at its %s', (close) => {
    const { scene, textures, shape, events, renders, frames } = fakeScene();
    warmShaders(scene, KEYS);
    frames(5);
    events.emit(close);
    frames(ALL);
    expect(renders).toHaveLength(2);
    expect(textures.remove).toHaveBeenCalledOnce();
    expect(shape.destroy).toHaveBeenCalledOnce();
    expect(events.count()).toBe(0);
    // A scene that shuts down is destroyed afterwards.
    events.emit('destroy');
    expect(textures.remove).toHaveBeenCalledOnce();
  });

  it('waits while the graphics context is lost, and goes on where it was', () => {
    const { scene, renderer, renders, frames } = fakeScene();
    warmShaders(scene, KEYS);
    frames(1);
    Object.assign(renderer, { contextLost: true });
    frames(ALL);
    expect(renders).toHaveLength(1);
    Object.assign(renderer, { contextLost: false });
    frames(4);
    expect(renders).toEqual([['shape'], ['fill']]);
  });

  it('makes nothing with the Canvas renderer, which has no shaders', () => {
    const { scene, textures, events } = fakeScene({ canvas: true });
    warmShaders(scene, KEYS);
    expect(textures.addDynamicTexture).not.toHaveBeenCalled();
    expect(events.count()).toBe(0);
  });
});
