import { THROW_FLIGHT_MS } from '@retroquack/shared';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setMotionSetting } from '../net/motionSetting.ts';
import type { Mark } from './MarkLayer.ts';
import { ThrowView } from './ThrowView.ts';

const { explode } = vi.hoisted(() => ({ explode: vi.fn() }));
vi.mock('./Effects.ts', () => ({ effectsOf: () => ({ explode }) }));

const FROM = { x: 0, y: 200 };
const TO = { x: 200, y: 200 };

/** A picture that keeps what was asked of it. */
function picture(x = 0, y = 0, texture = '', frame?: number) {
  const made = {
    x,
    y,
    texture,
    frame,
    depth: 0,
    flip: false,
    visible: true,
    destroyed: false,
    setDepth: (depth: number) => ((made.depth = depth), made),
    setVisible: (visible: boolean) => ((made.visible = visible), made),
    setPosition: (nextX: number, nextY: number) => ((made.x = nextX), (made.y = nextY), made),
    setTexture: (key: string, next?: number) => ((made.texture = key), (made.frame = next), made),
    setFlipX: (flip: boolean) => ((made.flip = flip), made),
    setOrigin: () => made,
    destroy: () => {
      made.destroyed = true;
    },
  };
  return made;
}

function office() {
  const images: ReturnType<typeof picture>[] = [];
  const tweens: { onComplete: () => void }[] = [];
  const graphics = () => {
    const made: Record<string, unknown> = {};
    for (const name of ['setDepth', 'clear', 'lineStyle', 'strokeCircle']) {made[name] = () => made;}
    return made;
  };
  const scene = {
    add: {
      graphics,
      image: (x: number, y: number, texture: string, frame?: number) => {
        const made = picture(x, y, texture, frame);
        images.push(made);
        return made;
      },
    },
    tweens: { add: (tween: { onComplete: () => void }) => tweens.push(tween) },
  } as unknown as Phaser.Scene;
  const luis = { x: TO.x, y: TO.y, chest: { x: TO.x, y: TO.y - 30 }, hit: vi.fn() };
  const people = new Map([['luis', luis]]);
  const throws = new ThrowView(scene, (session) => people.get(session));
  const marks = new Map<string, Mark>();
  const add = (id: number, kind = 'tomato') => marks.set(String(id), { id, kind, x: TO.x, y: TO.y });
  const sync = (focus = false, phase = 'discussion') => throws.sync({ chaos: { focus }, retro: { phase }, floorMarks: marks });
  /** The pictures of marks that lie on the floor. */
  const lying = () => images.filter((image) => image.texture === 'throw-marks' && !image.destroyed);
  return { throws, images, tweens, luis, people, marks, add, sync, lying };
}

const tomato = { thrower: 'ana', kind: 'tomato', from: FROM, to: TO, hit: null, mark: 1 } as const;
const LANDED = THROW_FLIGHT_MS;
const OVER = THROW_FLIGHT_MS + 1000;

afterEach(() => {
  setMotionSetting('system');
  vi.restoreAllMocks();
  explode.mockClear();
});

describe('the mark of a throw on screen', () => {
  it('waits for its own projectile to land, however early the room says so', () => {
    const { throws, add, sync, lying } = office();
    throws.launch(tomato, 0);
    add(1);
    sync();
    throws.update(LANDED - 1, false);
    expect(lying()).toEqual([]);
    throws.update(OVER, false);
    expect(lying()).toMatchObject([{ x: TO.x, y: TO.y, frame: 1, flip: false }]);
  });

  it('shows as soon as the room says so when its projectile already landed', () => {
    const { throws, add, sync, lying } = office();
    throws.launch(tomato, 0);
    throws.update(OVER, false);
    expect(lying()).toEqual([]);
    add(1);
    sync();
    expect(lying()).toHaveLength(1);
  });

  it('lies at rest for who came late, with no impact', () => {
    const { throws, add, sync, lying, luis } = office();
    add(1);
    add(5, 'paper');
    sync();
    throws.update(OVER, false);
    expect(lying()).toMatchObject([{ frame: 1, flip: false }, { frame: 5, flip: true }]);
    expect(explode).not.toHaveBeenCalled();
    expect(luis.hit).not.toHaveBeenCalled();
  });

  it('fades when the room no longer holds it, and goes at once with reduced motion', () => {
    const { add, sync, lying, marks, tweens } = office();
    add(1);
    add(2);
    sync();
    const [first] = lying();
    marks.delete('1');
    sync();
    expect([tweens.length, first?.destroyed]).toEqual([1, false]);
    tweens[0]?.onComplete();
    expect(first?.destroyed).toBe(true);
    setMotionSetting('reduced');
    marks.clear();
    sync();
    expect([tweens.length, lying()]).toEqual([1, []]);
  });

  it('stays in focus mode, which cuts what is in the air', () => {
    const { throws, images, add, sync, lying } = office();
    add(9);
    sync();
    throws.launch(tomato, 0);
    sync(true);
    expect(lying()).toHaveLength(1);
    expect(images.filter((image) => image.texture !== 'throw-marks').every((image) => image.destroyed)).toBe(true);
    throws.launch(tomato, 0);
    sync(false, 'writing');
    expect(images.filter((image) => !image.destroyed)).toEqual(lying());
  });
});

describe('the impact of a throw', () => {
  it('splashes once on the floor where it misses', () => {
    const { throws } = office();
    throws.launch(tomato, 0);
    throws.update(LANDED, false);
    throws.update(LANDED + 16, false);
    expect(explode).toHaveBeenCalledExactlyOnceWith('splash', TO.x, TO.y);
  });

  it('strikes who it hits, who sheds from the chest', () => {
    const { throws, luis, images } = office();
    throws.launch({ ...tomato, hit: 'luis' }, 0);
    throws.update(LANDED, false);
    expect(luis.hit).toHaveBeenCalledExactlyOnceWith(LANDED);
    expect(explode).toHaveBeenCalledExactlyOnceWith('shedJuice', luis.chest.x, luis.chest.y);
    expect(images[0]).toMatchObject({ texture: 'tomato-pop', x: luis.chest.x, y: luis.chest.y });
  });

  it('pops where the person it was going to hit was last seen, when they leave during the flight', () => {
    const { throws, images, luis, people } = office();
    throws.launch({ ...tomato, hit: 'luis' }, 0);
    luis.chest = { x: 290, y: 150 };
    throws.update(LANDED - 1, false);
    people.clear();
    throws.update(LANDED, false);
    expect(images[0]).toMatchObject({ texture: 'tomato-pop', x: 290, y: 150 });
    expect(explode).toHaveBeenCalledExactlyOnceWith(expect.anything(), 290, 150);
  });

  it('follows who it is going to hit', () => {
    const { throws, luis, images } = office();
    throws.launch({ ...tomato, hit: 'luis' }, 0);
    Object.assign(luis, { x: 260, chest: { x: 260, y: 170 } });
    throws.update(LANDED - 1, false);
    expect(images[0]?.x).toBeGreaterThan(255);
  });

  it('is not shown by a tab that comes back after the landing', () => {
    const { throws, luis, add, sync, lying } = office();
    throws.launch({ ...tomato, hit: 'luis' }, 0);
    add(1);
    sync();
    throws.update(60_000, false);
    expect(explode).not.toHaveBeenCalled();
    expect(luis.hit).not.toHaveBeenCalled();
    expect(lying()).toHaveLength(1);
  });

  it('is not even drawn by a tab that is hidden as the throw leaves', () => {
    const { throws, images, add, sync, lying } = office();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    throws.launch(tomato, 0);
    add(1);
    sync();
    expect(images).toEqual(lying());
    expect(lying()).toHaveLength(1);
  });

  it('gives way to the mark alone when reduced motion is turned on while a throw is in the air', () => {
    const { throws, images, luis, add, sync, lying } = office();
    throws.launch({ ...tomato, hit: 'luis' }, 0);
    add(1);
    sync();
    throws.update(100, false);
    expect(images[0]?.visible).toBe(true);
    throws.update(200, true);
    expect([images[0]?.visible, images[1]?.visible]).toEqual([false, false]);
    throws.update(LANDED, true);
    expect(lying()).toHaveLength(1);
    expect(images.filter((image) => !image.destroyed)).toEqual(lying());
    expect(luis.hit).not.toHaveBeenCalled();
    expect(explode).not.toHaveBeenCalled();
  });
});
