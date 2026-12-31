import type { Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { Darkness } from './Darkness.ts';
import type { Daylight } from './Daylight.ts';
import { setDepthIfChanged } from './depth.ts';
import { DiscoFloor } from './DiscoFloor.ts';
import { beaconAngle, beaconDrop, discoStep, lampScale, type EventView } from './eventView.ts';
import { helmetAt } from './headlamp.ts';
import { poseOf } from './officeSheet.ts';

/** How many pictures the mirror ball and the beacon turn through. */
const TURNS = 2;
/** Over the dark and every tint. The mirror ball hangs from the top of the screen, as the beacon does. */
const BALL_DEPTH = 965;
/** How far in front of its wearer a helmet is drawn, over the hair and hats of the character. */
const OVER_HEAD = 0.5;
/** The beacon: how far under the top of the view it hangs, and its own height. */
const BEACON_HANG = 40;
const BEACON_HEIGHT = 22;
const BEACON_DEPTH = 970;
/** Its cord and its light: the red of the palette, the reach and half angle of a beam, and the glow around the lamp, from the widest and faintest ring to the brightest. */
const CORD_COLOUR = 0x4b556b;
const BEACON_RED = 0xd24b47;
const SWEEP_REACH = 1200;
const SWEEPS = [{ halfAngle: 0.3, alpha: 0.16 }, { halfAngle: 0.14, alpha: 0.24 }] as const;
const HALO = [{ radius: 90, alpha: 0.08 }, { radius: 56, alpha: 0.14 }, { radius: 30, alpha: 0.24 }] as const;

/** Who wears a headlamp outside a blackout. */
const NOBODY: readonly LampWearer[] = [];

/** Somebody who wears a headlamp in a blackout. */
export interface LampWearer extends Point {
  /** The frame of the character that shows, which says where the head is and which way it faces. */
  frame: number;
  depth: number;
  alpha: number;
  /** Whether the character is drawn yet. Without it there is no head to put a helmet on. */
  dressed: boolean;
}

/** Everything of the moment that the show is drawn from. */
export interface ShowFrame {
  view: EventView | null;
  /** How long the beacon has been announcing, or null. */
  beacon: number | null;
  reducedMotion: boolean;
  wearers: readonly LampWearer[];
  /** The middles of what only glows in the dark, such as a duck. */
  glows: readonly Point[];
  /** The middle of the top edge of the screen, which the mirror ball and the beacon hang from. */
  top: Point;
}

/** Draws what an event of the red button does to the office, and the beacon that announces it. What it shows at each moment is decided by `eventView.ts` and `headlamp.ts`. */
export class EventShow {
  private readonly scene: Phaser.Scene;
  private readonly floor: DiscoFloor;
  private readonly ball: Phaser.GameObjects.Image;
  private readonly dark: Darkness;
  /** One helmet for each wearer, made as they are needed and hidden when they are not. */
  private readonly helmets: Phaser.GameObjects.Image[] = [];
  private readonly lamp: Phaser.GameObjects.Image;
  private readonly rays: Phaser.GameObjects.Graphics;

  private readonly daylight: Pick<Daylight, 'during'>;

  constructor(scene: Phaser.Scene, daylight: Pick<Daylight, 'during'>) {
    this.daylight = daylight;
    this.scene = scene;
    this.floor = new DiscoFloor(scene);
    // What hangs from the ceiling stays in its place on the screen while the camera follows a walk.
    this.ball = scene.add.image(0, 0, 'mirror-ball-1').setOrigin(0.5, 0).setScrollFactor(0).setDepth(BALL_DEPTH).setVisible(false);
    this.dark = new Darkness(scene);
    this.rays = scene.add.graphics().setScrollFactor(0).setDepth(BEACON_DEPTH - 1);
    this.lamp = scene.add.image(0, 0, 'beacon-1').setOrigin(0.5, 0).setScrollFactor(0).setDepth(BEACON_DEPTH).setVisible(false);
  }

  /** Brings the office to this moment of the event, or back to normal without one. */
  draw(frame: ShowFrame): void {
    const { view } = frame;
    const dark = view?.event === 'blackout' ? view : null;
    this.daylight.during(view?.event ?? null);
    this.disco(view?.event === 'disco' ? view : null, frame);
    this.blackout(dark, frame);
    this.wear(dark ? frame.wearers : NOBODY);
    this.announce(frame);
  }

  private disco(view: EventView | null, { reducedMotion, top }: ShowFrame): void {
    this.ball.setVisible(view !== null);
    if (!view) {
      this.floor.hide();
      return;
    }
    // Every frame, so that a window that changes size keeps it at the top.
    this.ball.setPosition(top.x, top.y);
    // With reduced motion the ball does not turn and the colours never change.
    const step = reducedMotion ? 0 : discoStep(view);
    this.ball.setTexture(`mirror-ball-${1 + (step % TURNS)}`);
    if (reducedMotion) {this.floor.showStill();}
    else {this.floor.show(step);}
  }

  private blackout(view: EventView | null, { reducedMotion, wearers, glows }: ShowFrame): void {
    if (view) {this.dark.show(wearers, glows, lampScale(view, reducedMotion));}
    else {this.dark.hide();}
  }

  private wear(wearers: readonly LampWearer[]): void {
    let index = 0;
    for (const wearer of wearers) {
      const helmet = (this.helmets[index] ??= this.scene.add.image(0, 0, 'helmet-down').setOrigin(0.5, 0));
      const { x, y } = helmetAt(wearer, wearer.frame);
      helmet.setTexture(`helmet-${poseOf(wearer.frame).direction}`).setPosition(x, y).setAlpha(wearer.alpha).setVisible(wearer.dressed);
      setDepthIfChanged(helmet, wearer.depth + OVER_HEAD);
      index += 1;
    }
    for (let spare = wearers.length; spare < this.helmets.length; spare += 1) {this.helmets[spare].setVisible(false);}
  }

  private announce({ beacon, reducedMotion, top }: ShowFrame): void {
    this.rays.clear();
    this.lamp.setVisible(beacon !== null);
    if (beacon === null) {return;}
    const drop = beaconDrop(beacon, reducedMotion);
    const y = Math.round(top.y - BEACON_HEIGHT + drop * (BEACON_HANG + BEACON_HEIGHT));
    const x = Math.round(top.x);
    const middle = y + BEACON_HEIGHT / 2;
    this.rays.fillStyle(CORD_COLOUR, 1).fillRect(x - 1, top.y, 2, Math.max(0, y - top.y));
    const angle = beaconAngle(beacon, reducedMotion);
    if (angle !== null) {this.sweep(x, middle, angle, drop);}
    for (const { radius, alpha } of HALO) {this.rays.fillStyle(BEACON_RED, alpha * drop).fillCircle(x, middle, radius);}
    this.lamp.setPosition(x, y).setTexture(`beacon-${angle !== null && Math.cos(angle) < 0 ? TURNS : 1}`);
  }

  /** Two beams of red light, opposite each other. */
  private sweep(x: number, y: number, angle: number, strength: number): void {
    for (const beam of [angle, angle + Math.PI]) {
      for (const { halfAngle, alpha } of SWEEPS) {
        const end = (side: number) => ({ x: x + Math.cos(beam + side) * SWEEP_REACH, y: y + Math.sin(beam + side) * SWEEP_REACH });
        const [from, to] = [end(-halfAngle), end(halfAngle)];
        this.rays.fillStyle(BEACON_RED, alpha * strength).fillTriangle(x, y, from.x, from.y, to.x, to.y);
      }
    }
  }
}
