import { PROPS } from '@retroquack/shared';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmbientLife, type AmbientDeps } from './AmbientLife.ts';
import { showingAt } from './ambientFrames.ts';

/** A picture that keeps its frame and whether it shows, and counts how often it is changed. */
function picture(key: string, frame = 0) {
  const made = {
    key,
    visible: true,
    frame: { name: frame },
    setFrame: vi.fn((next: number) => {
      made.frame.name = next;
      return made;
    }),
    setVisible: vi.fn((shown: boolean) => {
      made.visible = shown;
      return made;
    }),
    setOrigin: () => made,
    setDepth: () => made,
    setAlpha: () => made,
  };
  return made;
}

function office() {
  const images: ReturnType<typeof picture>[] = [];
  const scene = {
    add: {
      image: (_x: number, _y: number, key: string) => {
        const made = picture(key);
        images.push(made);
        return made;
      },
    },
  } as unknown as Phaser.Scene;
  const clock = { time: 0, online: true };
  let changed = () => {};
  const session = {
    serverNow: () => clock.time,
    getConnection: () => ({ online: clock.online, ended: false }),
    subscribe: (listener: () => void) => {
      changed = listener;
      return () => {};
    },
  };
  const props = PROPS.map((prop) => ({ prop, image: picture(prop.sprite, prop.frame) as unknown as Phaser.GameObjects.Image }));
  const person = { idle: vi.fn(), dropIn: vi.fn() };
  const ducks = { doze: vi.fn() };
  const sky = { tick: vi.fn() };
  const deps: AmbientDeps = { session, props, people: () => [person], ducks, sky };
  const life = new AmbientLife(scene, deps);
  life.listen();
  const connect = (online: boolean) => {
    clock.online = online;
    changed();
  };
  const of = (key: string) => images.filter((image) => image.key === key);
  const plants = props.filter(({ prop }) => prop.sprite === 'plants').map(({ image }) => image as unknown as ReturnType<typeof picture>);
  /** Runs a frame of the game at a moment, which is also the time of the server. */
  const at = (time: number, reduced = false) => {
    clock.time = time;
    life.update(time, reduced);
  };
  return { life, images, clock, person, ducks, sky, connect, of, plants, at };
}

afterEach(() => vi.restoreAllMocks());

describe('the ambient life of the office', () => {
  it('draws a screen for each computer, three hands for the clock and the steam of a mug', () => {
    const { of } = office();
    expect([of('screens-monitor'), of('screens-laptop'), of('clock-hands'), of('mug-steam')].map((list) => list.length)).toEqual([2, 1, 3, 1]);
  });

  it('moves the sky on its ticks, by the time of the server and the setting of the animations', () => {
    const { at, sky } = office();
    at(1000);
    at(1016, true);
    expect(sky.tick.mock.calls).toEqual([[1000, false], [1016, true]]);
  });

  it('works on the ticks of its clock and not on every frame', () => {
    const { at, person } = office();
    for (const time of [1000, 1016, 1050, 1099, 1100]) {at(time);}
    expect(person.idle.mock.calls.map(([time]) => time)).toEqual([1000, 1100]);
  });

  it('touches a picture only when what it shows changes', () => {
    const { at, of } = office();
    const [steam] = of('mug-steam');
    for (let time = 0; time <= 600; time += 100) {at(time);}
    expect(steam?.setFrame.mock.calls).toEqual([[1], [2]]);
  });

  it('keeps a screen the same through the time between two of its steps', () => {
    const { at, of } = office();
    const [screen] = of('screens-monitor');
    const start = 1_700_000_000_000;
    const from = start - showingAt(0, start).age;
    at(from);
    const calls = screen?.setFrame.mock.calls.length ?? 0;
    at(from + 100);
    expect(screen?.setFrame.mock.calls.length).toBe(calls);
  });

  it('takes the second hand away and rests the plants at once when reduced motion is turned on', () => {
    const { at, of, plants } = office();
    at(1000);
    at(1010, true);
    expect(of('clock-hands').map((hand) => hand.visible)).toEqual([true, true, false]);
    expect(plants.map((plant) => plant.frame.name).toSorted()).toEqual([0, 1, 2, 3]);
    at(1020);
    expect(of('clock-hands').map((hand) => hand.visible)).toEqual([true, true, true]);
  });

  it('does nothing while the tab is hidden', () => {
    const { at, person, ducks } = office();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    at(1000);
    expect(person.idle).not.toHaveBeenCalled();
    expect(ducks.doze).not.toHaveBeenCalled();
  });
});

describe('somebody new in the state', () => {
  it('does not drop in while the office is first read, and does afterwards', () => {
    const { life, person } = office();
    life.welcome(person);
    expect(person.dropIn).not.toHaveBeenCalled();
    life.seen();
    life.welcome(person);
    expect(person.dropIn).toHaveBeenCalledOnce();
  });

  it('does not drop in when a lost connection brings the state back, and does again after it', () => {
    const { life, person, connect } = office();
    life.seen();
    connect(false);
    connect(true);
    life.welcome(person);
    expect(person.dropIn).not.toHaveBeenCalled();
    life.seen();
    life.welcome(person);
    expect(person.dropIn).toHaveBeenCalledOnce();
  });

  it('does not drop in unseen, in a hidden tab', () => {
    const { life, person } = office();
    life.seen();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    life.welcome(person);
    expect(person.dropIn).not.toHaveBeenCalled();
  });
});
