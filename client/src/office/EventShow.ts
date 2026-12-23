import { DIRECTIONS, TILE, WALL_HEIGHT, WORLD, type Direction, type Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { beaconAngle, beaconDrop, discoStep, lampScale, type EventView } from './eventView.ts';
import { BEAM_LENGTH, beamLight, GLOW_RADIUS, glowLight, helmetAt, lampAt, poseOf } from './headlamp.ts';

/** The colours of the disco floor, from the palette of the office. */
const DISCO_COLOURS = ['c0507e', '4a86cc', '74b356', 'fcd24a', 'a574cf'].map((hex) => Number.parseInt(hex, 16));
/** How opaque a lit tile is, and the still tint that replaces the tiles with reduced motion. */
const TILE_ALPHA = 0.4;
const STILL_TINT = 0xa574cf;
const STILL_ALPHA = 0.25;
/** Over the floor and the rug, under the zones of a vote and every shadow. */
const TILE_DEPTH = 0.25;
/** How many colours the pattern moves on from one row to the next, which makes it run in diagonals. */
const ROW_SHIFT = 2;
/** How many pictures the mirror ball and the beacon turn through. */
const TURNS = 2;
/** Over the dark and every tint. The mirror ball hangs from the top of the screen, as the beacon does. */
const BALL_DEPTH = 965;
/** The dark covers the office, names and bubbles included. */
const DARK_DEPTH = 960;
/** The dark is drawn at half the size of the world and scaled up, which costs a quarter and keeps the edges of the lights in pixels. */
const DARK_SCALE = 2;
/** How far in front of its wearer a helmet is drawn, over the hair and hats of the character. */
const OVER_HEAD = 0.5;
const DARK_COLOUR = 'rgba(12, 8, 18, 0.93)';
/** The colour of the light of a headlamp, and how strongly it tints what it shows. */
const LIGHT_COLOUR = { red: 255, green: 232, blue: 170 };
/** The opacity of a pixel that hides what is under it. */
const OPAQUE = 255;
const LIGHT_TINT = 0.14;
const RGBA = 4;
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

/** Makes the picture of a light once, so that a frame of the dark only copies it. `light` says how lit each place is, from the middle. */
function lightTexture(scene: Phaser.Scene, key: string, radius: number, light: (x: number, y: number) => number): Phaser.Textures.CanvasTexture {
  const half = radius / DARK_SCALE;
  const size = half * 2;
  const texture = scene.textures.createCanvas(key, size, size);
  if (!texture) {
    throw new Error(`The texture ${key} already exists`);
  }
  const image = texture.context.createImageData(size, size);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const alpha = light((column - half + 0.5) * DARK_SCALE, (row - half + 0.5) * DARK_SCALE);
      image.data.set([LIGHT_COLOUR.red, LIGHT_COLOUR.green, LIGHT_COLOUR.blue, Math.round(alpha * OPAQUE)], (row * size + column) * RGBA);
    }
  }
  texture.context.putImageData(image, 0, 0);
  return texture;
}

/** Draws what an event of the red button does to the office, and the beacon that announces it. What it shows at each moment is decided by `eventView.ts` and `headlamp.ts`. */
export class EventShow {
  private readonly scene: Phaser.Scene;
  private readonly tiles: Phaser.GameObjects.Graphics;
  private readonly ball: Phaser.GameObjects.Image;
  private readonly dark: Phaser.GameObjects.Image;
  private readonly canvas: Phaser.Textures.CanvasTexture;
  private readonly beams: Record<Direction, Phaser.Textures.CanvasTexture>;
  private readonly glow: Phaser.Textures.CanvasTexture;
  /** One helmet for each wearer, made as they are needed and hidden when they are not. */
  private readonly helmets: Phaser.GameObjects.Image[] = [];
  private readonly lamp: Phaser.GameObjects.Image;
  private readonly rays: Phaser.GameObjects.Graphics;
  /** What is drawn now, so that the floor and the dark are drawn again only when they change. */
  private floorKey = '';
  private darkKey = '';

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.tiles = scene.add.graphics().setDepth(TILE_DEPTH);
    // What hangs from the ceiling stays in its place on the screen while the camera follows a walk.
    this.ball = scene.add.image(0, 0, 'mirror-ball-1').setOrigin(0.5, 0).setScrollFactor(0).setDepth(BALL_DEPTH).setVisible(false);
    const canvas = scene.textures.createCanvas('darkness', WORLD.width / DARK_SCALE, WORLD.height / DARK_SCALE);
    if (!canvas) {
      throw new Error('The texture darkness already exists');
    }
    this.canvas = canvas;
    this.dark = scene.add.image(0, 0, 'darkness').setOrigin(0).setScale(DARK_SCALE).setDepth(DARK_DEPTH).setVisible(false);
    this.beams = Object.fromEntries(
      DIRECTIONS.map((direction) => [direction, lightTexture(scene, `beam-${direction}`, BEAM_LENGTH, (x, y) => beamLight(x, y, direction))]),
    ) as Record<Direction, Phaser.Textures.CanvasTexture>;
    this.glow = lightTexture(scene, 'duck-light', GLOW_RADIUS, glowLight);
    this.rays = scene.add.graphics().setScrollFactor(0).setDepth(BEACON_DEPTH - 1);
    this.lamp = scene.add.image(0, 0, 'beacon-1').setOrigin(0.5, 0).setScrollFactor(0).setDepth(BEACON_DEPTH).setVisible(false);
  }

  /** Brings the office to this moment of the event, or back to normal without one. */
  draw(frame: ShowFrame): void {
    const { view } = frame;
    const dark = view?.event === 'blackout' ? view : null;
    this.disco(view?.event === 'disco' ? view : null, frame);
    this.blackout(dark, frame);
    this.wear(dark ? frame.wearers : NOBODY);
    this.announce(frame);
  }

  private disco(view: EventView | null, { reducedMotion, top }: ShowFrame): void {
    this.ball.setVisible(view !== null);
    // Every frame, so that a window that changes size keeps it at the top.
    if (view) {this.ball.setPosition(top.x, top.y);}
    // With reduced motion the colours never change.
    const step = view && !reducedMotion ? discoStep(view) : 0;
    const key = view ? `${reducedMotion}:${step}` : '';
    if (key === this.floorKey) {return;}
    this.floorKey = key;
    this.tiles.clear();
    if (!view) {return;}
    this.ball.setTexture(`mirror-ball-${1 + (step % TURNS)}`);
    if (reducedMotion) {
      this.tiles.fillStyle(STILL_TINT, STILL_ALPHA).fillRect(0, WALL_HEIGHT, WORLD.width, WORLD.height - WALL_HEIGHT);
      return;
    }
    this.paintTiles(step);
  }

  /** Colours the floor tiles for one step of the disco, each row shifted so that the colours run diagonally. */
  private paintTiles(step: number): void {
    for (let row = 0; row < (WORLD.height - WALL_HEIGHT) / TILE; row += 1) {
      for (let column = 0; column < WORLD.width / TILE; column += 1) {
        const colour = DISCO_COLOURS[(column + row * ROW_SHIFT + step) % DISCO_COLOURS.length] ?? STILL_TINT;
        this.tiles.fillStyle(colour, TILE_ALPHA).fillRect(column * TILE, WALL_HEIGHT + row * TILE, TILE, TILE);
      }
    }
  }

  private blackout(view: EventView | null, { reducedMotion, wearers, glows }: ShowFrame): void {
    this.dark.setVisible(view !== null);
    if (!view) {
      this.darkKey = '';
      return;
    }
    const lights = this.lightsOf(wearers, glows, lampScale(view, reducedMotion));
    const key = lights.map(({ picture, size, x, y }) => `${picture.key}:${size}:${x},${y}`).join(';');
    if (key === this.darkKey) {return;}
    this.darkKey = key;
    const { context, width, height } = this.canvas;
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = 1;
    context.clearRect(0, 0, width, height);
    context.fillStyle = DARK_COLOUR;
    context.fillRect(0, 0, width, height);
    // The first pass takes the dark away, and the second tints what it showed.
    for (const [operation, alpha] of [['destination-out', 1], ['source-over', LIGHT_TINT]] as const) {
      context.globalCompositeOperation = operation;
      context.globalAlpha = alpha;
      for (const { picture, size, x, y } of lights) {
        context.drawImage(picture.canvas, x, y, size, size);
      }
    }
    this.canvas.refresh();
  }

  /** Where each light falls on the picture of the dark, and how large it is there. */
  private lightsOf(wearers: readonly LampWearer[], glows: readonly Point[], scale: number) {
    return [
      ...wearers.map((wearer) => ({ picture: this.beams[poseOf(wearer.frame).direction], at: lampAt(wearer, wearer.frame) })),
      ...glows.map((at) => ({ picture: this.glow, at })),
    ].map(({ picture, at }) => {
      const size = Math.round(picture.width * scale);
      return { picture, size, x: Math.round(at.x / DARK_SCALE - size / 2), y: Math.round(at.y / DARK_SCALE - size / 2) };
    });
  }

  private wear(wearers: readonly LampWearer[]): void {
    let index = 0;
    for (const wearer of wearers) {
      const helmet = (this.helmets[index] ??= this.scene.add.image(0, 0, 'helmet-down').setOrigin(0.5, 0));
      const { x, y } = helmetAt(wearer, wearer.frame);
      helmet.setTexture(`helmet-${poseOf(wearer.frame).direction}`).setPosition(x, y).setDepth(wearer.depth + OVER_HEAD).setAlpha(wearer.alpha).setVisible(wearer.dressed);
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
