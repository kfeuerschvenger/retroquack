import type { Point } from '@retroquack/shared';
import Phaser from 'phaser';
import type { ObjectId, ScreenRect } from '../bridge/officeBridge.ts';
import { setDepthIfChanged } from './depth.ts';
import type { Step } from './responses.ts';
import { STRIKE_FRAME_MS, strikeSequence } from './strike.ts';
import { Shadow } from './shadows.ts';
import { createGlow } from './textures.ts';

/** The width of the shadow under an object, and the depth that keeps an arrow over everything else. */
const SHADOW_WIDTH = 46;
const ARROW_DEPTH = 940;
/** How far the arrow of a pending object moves with the wave, and how far it sits from the object when it is at rest on the side of its base. */
const ARROW_BOUNCE = 6;
const ARROW_BASE_GAP = 6;
/** The glow of a pending object swings between these opacities, and the glow follows its target by this share of the way each frame. */
const PENDING_GLOW_MIN = 0.45;
const PENDING_GLOW_SWING = 0.55;
const GLOW_EASING = 0.2;

interface Options {
  id: ObjectId;
  at: Point;
  /** Where a character stands to use it. */
  spot: Point;
  /** The names of its pictures. Without an open one, using it does not change how it looks. */
  sprites: { closed: string; open?: string; strike?: readonly string[]; frame?: number };
  onUse: () => void;
  /** How far in front of the things at its height it is drawn, for an object that lies on a piece of furniture. Those have no shadow of their own. */
  lift?: number;
  /** The width of its shadow, when it is not the usual one. */
  shadow?: number;
  /** How tall it stands, which sets how far its shadow leans, when its picture is taller than that. */
  castHeight?: number;
  /** Which objects it asks for attention with, when not by itself. */
  kind?: string;
  /** Which side of the object the arrow of a pending object sits on. An object at the top of the wall has no room above it. */
  arrow?: 'above' | 'below';
}

/** The opacity that the glow of an object moves towards: full while it can be used, a pulse while it is pending, none otherwise. */
function glowTarget(highlighted: boolean, wave: number, pending: boolean): number {
  if (highlighted) {
    return 1;
  }
  return pending ? PENDING_GLOW_MIN + PENDING_GLOW_SWING * wave : 0;
}

/** An object that people use, with a window or without. It glows when it can be used, and pulses under an arrow until its first use, so that nobody has to guess. */
export class Furniture {
  readonly id: ObjectId;
  readonly kind: string | undefined;
  spot: Point;
  hovered = false;
  private used = false;
  private at: Point;
  /** How far over the floor it is drawn. */
  private height = 0;
  /** Room over it that its label and arrow leave free, for who sits on it. */
  private headroom = 0;
  /** Whether somebody sits on it. */
  private occupied = false;
  /** The frame on show, for an object that is drawn from a sheet. */
  private frame: number | undefined;
  /** How far from its place a response draws it, and whether it shows a picture of the response. */
  private readonly nudge = { x: 0, y: 0 };
  private posed = false;
  /** The height of its picture at rest, which its label, glow and arrow go by. */
  private readonly tall: number;
  private readonly shadow?: Shadow;
  private readonly sprites: Options['sprites'];
  private readonly below: boolean;
  private readonly image: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly arrow: Phaser.GameObjects.Image;
  private readonly scene: Phaser.Scene;

  constructor(scene: Phaser.Scene, { id, at, spot, sprites, onUse, lift, arrow, kind, shadow = SHADOW_WIDTH, castHeight }: Options) {
    this.scene = scene;
    this.id = id;
    this.kind = kind;
    this.at = at;
    this.sprites = sprites;
    this.below = arrow === 'below';
    this.spot = spot;
    this.frame = sprites.frame;
    const depth = at.y + (lift ?? 0);
    this.image = scene.add.image(at.x, at.y, sprites.closed, sprites.frame).setOrigin(0.5, 1).setDepth(depth).setInteractive({ useHandCursor: true });
    this.tall = this.image.height;
    if (lift === undefined) {this.shadow = new Shadow(scene, at, shadow, castHeight ?? this.tall);}
    this.glow = scene.add.image(at.x, at.y - this.tall / 2, this.glowOf(sprites.closed), sprites.frame ?? 0).setDepth(depth - 0.5).setAlpha(0);
    this.arrow = scene.add.image(at.x, 0, 'arrow').setOrigin(0.5, this.below ? 0 : 1).setFlipY(this.below).setDepth(ARROW_DEPTH);
    this.image.on('pointerover', () => (this.hovered = true));
    this.image.on('pointerout', () => (this.hovered = false));
    this.image.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      onUse();
    });
  }

  /** The texture of the glow around one of its pictures, which is built the first time it is asked for. Objects that share a picture share its glow, and the glow of a sheet has its frames. */
  private glowOf(picture: string): string {
    const key = `glow-${picture}`;
    if (!this.scene.textures.exists(key)) {createGlow(this.scene, key, picture, this.image.width, this.image.height);}
    return key;
  }

  /** Puts an object that moves at a place, showing a frame of its sheet. Where to stand to use it goes along. It does nothing when nothing changed, so it can run on every frame. */
  moveTo({ x, y }: Point, frame: number, height: number, headroom: number, occupied = false): void {
    this.headroom = headroom;
    const inPlace = x === this.at.x && y === this.at.y && height === this.height;
    if (inPlace && frame === this.frame && occupied === this.occupied) {return;}
    this.spot = { x: x + this.spot.x - this.at.x, y: y + this.spot.y - this.at.y };
    this.at = { x, y };
    this.height = height;
    this.frame = frame;
    this.occupied = occupied;
    // Half a pixel behind, so that who sits on it is drawn over it.
    const depth = y - 0.5;
    // Who sits on it has the upright shadow, and theirs and its own are one.
    this.shadow?.moveTo(x, y, occupied || height > 0);
    this.image.setFrame(frame);
    this.glow.setFrame(frame);
    this.place();
    setDepthIfChanged(this.image, depth);
    setDepthIfChanged(this.glow, depth - 0.5);
  }

  /** How far down a response draws it, which whoever sits on it goes along with. */
  get sink(): number {
    return this.nudge.y;
  }

  /** Draws a step of a response: a frame of a sheet of its own, off its place, or both. Its shadow stays on the floor. */
  pose({ frame, dx = 0, dy = 0 }: Step, sheet?: string): void {
    if (sheet) {
      this.posed = true;
      this.image.setTexture(sheet, frame);
      // The glow takes the shape of the frame, or it would outline what has moved away, such as the dome of a button.
      this.glow.setTexture(this.glowOf(sheet), frame);
    }
    this.nudge.x = dx;
    this.nudge.y = dy;
    this.place();
  }

  /** Puts it back as it was before a response. */
  rest(): void {
    if (this.posed) {
      this.posed = false;
      this.image.setTexture(this.sprites.closed, this.frame);
      this.glow.setTexture(this.glowOf(this.sprites.closed), this.frame ?? 0);
    }
    this.nudge.x = 0;
    this.nudge.y = 0;
    this.place();
  }

  private place(): void {
    const x = this.at.x + this.nudge.x;
    const y = this.at.y - this.height + this.nudge.y;
    this.image.setPosition(x, y);
    // A frame of a response can be taller than the picture at rest, and both stand on the same line.
    this.glow.setPosition(x, y - this.image.height / 2);
    this.arrow.setX(x);
  }

  /** The point that somebody who stands at a place turns to. In front of it they look straight up, wherever along it they stand, since a slight turn reads as looking at something else. */
  facingPoint(from: Point): Point {
    return from.y > this.at.y ? { x: from.x, y: this.at.y } : this.at;
  }

  open(): void {
    this.used = true;
    if (this.sprites.open) {this.image.setTexture(this.sprites.open);}
  }

  close(): void {
    this.image.setTexture(this.sprites.closed);
  }

  /** Plays the pictures of a strike and returns to the still one. */
  strike(reducedMotion: boolean): void {
    for (const [index, key] of strikeSequence(this.sprites, reducedMotion).entries()) {
      this.scene.time.delayedCall(index * STRIKE_FRAME_MS, () => this.image.setTexture(key));
    }
  }

  /** Shows the hand cursor only to a person who may use it. */
  offer(usable: boolean): void {
    if (this.image.input) {this.image.input.cursor = usable ? 'pointer' : 'default';}
  }

  /** Whether it has been used yet. */
  get wasUsed(): boolean {
    return this.used;
  }

  /** Updates the glow. The wave goes from 0 to 1 and moves the pulse and the arrow. A pending object pulses under its arrow, and `pending` is whether it still has something to show. */
  update(highlighted: boolean, wave: number, pending: boolean): void {
    const bounce = Math.round(wave * ARROW_BOUNCE);
    const rest = this.below ? this.at.y + ARROW_BASE_GAP + bounce : this.at.y - this.tall - this.headroom - 8 - bounce;
    this.arrow.setVisible(pending && !highlighted).setY(rest + this.nudge.y);
    this.glow.setAlpha(Phaser.Math.Linear(this.glow.alpha, glowTarget(highlighted, wave, pending), GLOW_EASING));
  }

  /** Its rectangle in CSS pixels, which is where its window comes from. */
  onScreen(scene: Phaser.Scene): ScreenRect {
    const { zoom, worldView } = scene.cameras.main;
    const scale = zoom * scene.scale.zoom;
    const round = (value: number) => Math.round(value * 10) / 10;
    return {
      x: round((this.at.x - this.image.width / 2 - worldView.x) * scale),
      y: round((this.at.y - this.tall - this.headroom - worldView.y) * scale),
      width: round(this.image.width * scale),
      height: round(this.tall * scale),
    };
  }
}
