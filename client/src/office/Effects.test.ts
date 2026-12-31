import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setMotionSetting } from '../net/motionSetting.ts';
import { effectsOf } from './Effects.ts';

vi.mock('phaser', () => ({ default: { Scenes: { Events: { SHUTDOWN: 'shutdown', DESTROY: 'destroy' } } } }));

interface Speck {
  x: number;
  y: number;
  alpha: number;
  frame: number;
  age: number;
  life: number;
  setPosition: () => void;
}

interface Config {
  lifespan: { onEmit: (particle: Speck) => number };
  x: { onUpdate: (particle: Speck, key: string, share: number, value: number) => number };
  y: { onUpdate: (particle: Speck, key: string, share: number, value: number) => number };
  alpha: { onUpdate: (particle: Speck) => number };
  deathCallback: (particle: Speck) => void;
}

/** An emitter that runs the callbacks of its particles as Phaser does. It uses a particle again, adding to its place, which only a natural death takes back to 0. */
function fakeEmitter(texture: string, config: Config) {
  let alive: Speck[] = [];
  const dead: Speck[] = [];
  function unused(): Speck {
    const particle: Speck = { x: 0, y: 0, alpha: 1, frame: -1, age: 0, life: 0, setPosition: () => ((particle.x = 0), (particle.y = 0)) };
    return particle;
  }
  const emitter = {
    texture,
    depth: 0,
    setDepth: (depth: number) => {
      emitter.depth = depth;
      return emitter;
    },
    explode: (_count: number, x: number, y: number) => {
      const particle = dead.pop() ?? unused();
      particle.x += x;
      particle.y += y;
      particle.age = 0;
      particle.life = config.lifespan.onEmit(particle);
      alive.push(particle);
    },
    getAliveParticleCount: () => alive.length,
    forEachAlive: (callback: (particle: Speck) => void) => alive.forEach((particle) => callback(particle)),
    killAll: () => {
      dead.push(...alive);
      alive = [];
    },
    particles: () => alive,
    pass(ms: number) {
      for (const particle of alive) {
        const share = Math.min(1, particle.age / particle.life);
        particle.x = config.x.onUpdate(particle, 'x', share, particle.x);
        particle.y = config.y.onUpdate(particle, 'y', share, particle.y);
        particle.alpha = config.alpha.onUpdate(particle);
        particle.age += ms;
      }
      const spent = alive.filter((particle) => particle.age >= particle.life);
      alive = alive.filter((particle) => particle.age < particle.life);
      for (const particle of spent) {
        config.deathCallback(particle);
        particle.setPosition();
        dead.push(particle);
      }
    },
  };
  return emitter;
}

function office() {
  const emitters: ReturnType<typeof fakeEmitter>[] = [];
  const closers = new Map<string, Set<() => void>>();
  const scene = {
    textures: { get: () => ({ get: (frame: number) => frame }) },
    events: {
      once: (event: string, listener: () => void) => closers.set(event, (closers.get(event) ?? new Set()).add(listener)),
      off: (event: string, listener: () => void) => closers.get(event)?.delete(listener),
    },
    add: {
      particles: (_x: number, _y: number, texture: string, config: Config) => {
        const emitter = fakeEmitter(texture, config);
        emitters.push(emitter);
        return emitter;
      },
    },
  } as unknown as Phaser.Scene;
  const effects = effectsOf(scene);
  const particles = () => emitters.flatMap((emitter) => emitter.particles());
  const feathers = () => emitters.filter(({ texture }) => texture === 'feathers');
  const pass = (ms: number) => {
    // In steps, as frames do.
    for (let elapsed = 0; elapsed < ms; elapsed += 50) {
      for (const emitter of emitters) {emitter.pass(50);}
    }
  };
  return { scene, effects, emitters, particles, feathers, pass, close: () => closers.get('shutdown')?.forEach((close) => close()) };
}

afterEach(() => {
  setMotionSetting('system');
  vi.restoreAllMocks();
});

describe('the effects of the office', () => {
  it('are made once for a scene, with one emitter for each layer of each sheet', () => {
    const { scene, effects, emitters } = office();
    expect(effectsOf(scene)).toBe(effects);
    expect(emitters.map(({ texture, depth }) => [texture, depth])).toEqual([['puffs', 1.5], ['feathers', 1.6], ['feathers', 943], ['juice-drops', 943], ['paper-bits', 943]]);
  });

  it('burst at a point, and each particle goes away after its life', () => {
    const { effects, particles, pass } = office();
    effects.explode('step', 100, 200);
    expect(particles()).toMatchObject([{ x: 100, y: 200 }]);
    pass(2000);
    expect(particles()).toEqual([]);
  });

  it('cap the particles of the room at 150', () => {
    const { effects, particles } = office();
    for (let burst = 0; burst < 100; burst += 1) {effects.explode('crash', 100, 200);}
    expect(particles()).toHaveLength(150);
  });

  it('cap the feathers at 12, falling and resting together, without stopping the dust', () => {
    const { effects, particles, pass } = office();
    for (let burst = 0; burst < 4; burst += 1) {effects.explode('shedTwo', 100, 200);}
    pass(2500);
    for (let burst = 0; burst < 10; burst += 1) {effects.explode('shedTwo', 100, 200);}
    expect(particles()).toHaveLength(12);
    effects.explode('step', 100, 200);
    expect(particles()).toHaveLength(13);
  });

  it('lay a feather down where it lands, under people', () => {
    const { effects, feathers, pass } = office();
    effects.explode('shedOne', 100, 200);
    const [resting, falling] = feathers();
    expect(falling?.particles()).toMatchObject([{ x: 100, y: 180 }]);
    pass(2000);
    expect(falling?.particles()).toEqual([]);
    const [feather] = resting?.particles() ?? [];
    expect(feather?.y).toBe(200);
    expect(resting?.depth).toBeLessThan(2);
    pass(6000);
    expect(resting?.particles()).toEqual([]);
  });

  it('do nothing with reduced motion, and take away what is there when it is turned on', () => {
    const { effects, particles } = office();
    effects.explode('crash', 100, 200);
    setMotionSetting('reduced');
    expect(particles()).toEqual([]);
    effects.explode('crash', 100, 200);
    expect(particles()).toEqual([]);
    setMotionSetting('full');
    effects.explode('step', 100, 200);
    expect(particles()).toHaveLength(1);
  });

  it('are born where they are asked to, after reduced motion took away live ones', () => {
    const { effects, particles } = office();
    effects.explode('step', 100, 200);
    setMotionSetting('reduced');
    setMotionSetting('full');
    effects.explode('step', 300, 250);
    expect(particles()).toMatchObject([{ x: 300, y: 250 }]);
  });

  it('are made again for a scene that starts again', () => {
    const { scene, effects, emitters, close } = office();
    close();
    expect(effectsOf(scene)).not.toBe(effects);
    expect(emitters).toHaveLength(10);
  });

  it('start still for who has reduced motion already', () => {
    setMotionSetting('reduced');
    const { effects, particles } = office();
    effects.explode('crash', 100, 200);
    expect(particles()).toEqual([]);
  });

  it('keep nothing for a hidden tab, so that nothing bursts on the way back', () => {
    const { effects, particles } = office();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    effects.explode('crash', 100, 200);
    expect(particles()).toEqual([]);
  });

  it('stop following the setting when the office closes', () => {
    const { effects, particles, close } = office();
    effects.explode('step', 100, 200);
    close();
    setMotionSetting('reduced');
    expect(particles()).toHaveLength(1);
  });
});
