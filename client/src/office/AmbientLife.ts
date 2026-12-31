/**
 * What moves in the office while nobody does anything: the sky of the windows, the screens, the clock, the cooler, the plants, the steam of a mug, the sleeping duck and the small gestures of people. One clock drives all of it, and a picture is touched only when what it shows changes.
 */
import { COMPUTER, MUG, PROPS, WALL_PROPS, type Prop } from '@retroquack/shared';
import type Phaser from 'phaser';
import type { OfficeSession } from '../net/session.ts';
import { coolerFrame, dozeAt, handFrame, plantFrame, screenFrame, steamFrame, type Computer, type Doze, type Hand } from './ambientFrames.ts';
import type { PlacedProp } from './props.ts';

/** How often the ambient things are looked at. No picture of theirs lasts less than twice this. */
const TICK_MS = 100;

/** Where the glass of each computer starts, from the position of its prop. */
const GLASS: Record<Computer, { dx: number; dy: number }> = {
  monitor: { dx: -19, dy: -39 },
  laptop: { dx: -11, dy: -29 },
};
/** Just over the thing that it is drawn on. */
const OVER = 0.1;
/** From the position of the clock, which is the bottom of its face, to its top left corner. */
const CLOCK_CORNER = { dx: -11, dy: -22 };
/** Over the backdrop, which the face is a part of, and under everybody. */
const HAND_DEPTH = 0.1;
const HANDS: readonly Hand[] = ['hour', 'minute', 'second'];
/** From the position of the mug on the low table to the top left corner of its steam. */
const STEAM_CORNER = { dx: -6, dy: -24 };
const STEAM_ALPHA = 0.55;

/** A picture that changes with the time. A frame of null hides it. */
interface Moving {
  image: Phaser.GameObjects.Image;
  frameAt: (time: number, reducedMotion: boolean) => number | null;
}

/** Somebody who stands around, as this needs them. */
export interface Idler {
  idle: (time: number, reducedMotion: boolean) => void;
  dropIn: () => void;
}

export interface AmbientDeps {
  session: Pick<OfficeSession, 'serverNow' | 'getConnection' | 'subscribe'>;
  props: readonly PlacedProp[];
  people: () => Iterable<Idler>;
  ducks: { doze: (doze: Doze) => void };
  /** The sky of the windows and the beams under it. */
  sky: { tick: (time: number, reducedMotion: boolean) => void };
}

const depthOf = ({ y, lift = 0 }: Prop): number => y + lift + OVER;

function screens(scene: Phaser.Scene): Moving[] {
  return PROPS.filter((prop) => prop.sprite === 'computers').map((prop, index) => {
    const computer: Computer = prop.frame === COMPUTER.laptop ? 'laptop' : 'monitor';
    const { dx, dy } = GLASS[computer];
    const image = scene.add.image(prop.x + dx, prop.y + dy, `screens-${computer}`, 0).setOrigin(0).setDepth(depthOf(prop));
    return { image, frameAt: (time, reducedMotion) => screenFrame(index, computer, time, reducedMotion) };
  });
}

function clockHands(scene: Phaser.Scene): Moving[] {
  return WALL_PROPS.filter((prop) => prop.sprite === 'clock-face').flatMap(({ x, y }) =>
    HANDS.map((hand) => {
      const image = scene.add.image(x + CLOCK_CORNER.dx, y + CLOCK_CORNER.dy, 'clock-hands', 0).setOrigin(0).setDepth(HAND_DEPTH);
      // The second hand is nothing but movement, so reduced motion takes it away.
      return { image, frameAt: (time: number, reducedMotion: boolean) => (reducedMotion && hand === 'second' ? null : handFrame(hand, time)) };
    }),
  );
}

function mugSteam(scene: Phaser.Scene): Moving[] {
  return PROPS.filter((prop) => prop.sprite === 'mugs' && prop.frame === MUG.duck).map((prop) => {
    const image = scene.add.image(prop.x + STEAM_CORNER.dx, prop.y + STEAM_CORNER.dy, 'mug-steam', 0).setOrigin(0).setDepth(depthOf(prop)).setAlpha(STEAM_ALPHA);
    return { image, frameAt: (time, reducedMotion) => (reducedMotion ? 0 : steamFrame(time)) };
  });
}

function greenery(props: readonly PlacedProp[]): Moving[] {
  return props.flatMap(({ prop, image }) => {
    if (prop.sprite === 'cooler-bubbles') {return [{ image, frameAt: (time: number, reducedMotion: boolean) => (reducedMotion ? 0 : coolerFrame(time)) }];}
    if (prop.sprite !== 'plants') {return [];}
    const rest = prop.frame ?? 0;
    return [{ image, frameAt: (time: number, reducedMotion: boolean) => (reducedMotion ? rest : plantFrame(rest, time)) }];
  });
}

function show({ image, frameAt }: Moving, time: number, reducedMotion: boolean): void {
  const frame = frameAt(time, reducedMotion);
  const shown = frame !== null;
  if (image.visible !== shown) {image.setVisible(shown);}
  if (shown && Number(image.frame.name) !== frame) {image.setFrame(frame);}
}

export class AmbientLife {
  private readonly deps: AmbientDeps;
  private readonly moving: readonly Moving[];
  private tickedAt = Number.NEGATIVE_INFINITY;
  private reduced = false;
  /** Whether the office has been seen as it is, so that somebody new in it is somebody who came in just now. */
  private watching = false;

  constructor(scene: Phaser.Scene, deps: AmbientDeps) {
    this.deps = deps;
    this.moving = [...screens(scene), ...clockHands(scene), ...mugSteam(scene), ...greenery(deps.props)];
  }

  /** Returns how to stop. What the state holds after a lost connection is news of nobody: they may have come in long before. */
  listen(): () => void {
    const { session } = this.deps;
    return session.subscribe(() => {
      if (!session.getConnection().online) {this.watching = false;}
    });
  }

  /** Somebody appeared in the state. Only who comes in while this page looks drops in. */
  welcome(newcomer: Idler): void {
    if (this.watching && !document.hidden) {newcomer.dropIn();}
  }

  /** Everybody who is in the state is now in the office. */
  seen(): void {
    this.watching = true;
  }

  /** Runs on every frame and works on the ticks of its clock, and at once when the setting of the animations changes. */
  update(now: number, reducedMotion: boolean): void {
    if (document.hidden || (now - this.tickedAt < TICK_MS && reducedMotion === this.reduced)) {return;}
    this.tickedAt = now;
    this.reduced = reducedMotion;
    const time = this.deps.session.serverNow();
    for (const moving of this.moving) {show(moving, time, reducedMotion);}
    for (const person of this.deps.people()) {person.idle(time, reducedMotion);}
    this.deps.ducks.doze(dozeAt(time, reducedMotion));
    this.deps.sky.tick(time, reducedMotion);
  }
}
