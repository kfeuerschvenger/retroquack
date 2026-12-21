import type { Point } from '@retroquack/shared';
import Phaser from 'phaser';
import type { ObjectId, ScreenRect } from '../bridge/officeBridge.ts';
import { createGlow, shadowTexture } from './textures.ts';

/** How close a character must be to use an object. */
const REACH = 58;

interface Options {
  id: ObjectId;
  at: Point;
  /** Where a character stands to use it. */
  spot: Point;
  /** The names of its pictures. Without an open one, using it does not change how it looks. */
  sprites: { closed: string; open?: string };
  onUse: () => void;
  /** How far in front of the things at its height it is drawn, for an object that lies on a piece of furniture. Those have no shadow of their own. */
  lift?: number;
  /** Which side of the object the arrow of a pending object sits on. An object at the top of the wall has no room above it. */
  arrow?: 'above' | 'below';
}

/** An object that people use, with a window or without. It glows when it can be used, and pulses under an arrow until its first use, so that nobody has to guess. */
export class Furniture {
  readonly id: ObjectId;
  readonly spot: Point;
  hovered = false;
  private used = false;
  private readonly at: Point;
  private readonly sprites: Options['sprites'];
  private readonly below: boolean;
  private readonly image: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly arrow: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, { id, at, spot, sprites, onUse, lift, arrow }: Options) {
    this.id = id;
    this.at = at;
    this.sprites = sprites;
    this.below = arrow === 'below';
    this.spot = spot;
    if (lift === undefined) scene.add.image(at.x, at.y - 1, shadowTexture(scene, 46)).setDepth(1);
    const depth = at.y + (lift ?? 0);
    this.image = scene.add.image(at.x, at.y, sprites.closed).setOrigin(0.5, 1).setDepth(depth).setInteractive({ useHandCursor: true });
    createGlow(scene, `${id}-glow`, sprites.closed, this.image.width, this.image.height);
    this.glow = scene.add.image(at.x, at.y - this.image.height / 2, `${id}-glow`, 0).setDepth(depth - 0.5).setAlpha(0);
    this.arrow = scene.add.image(at.x, 0, 'arrow').setOrigin(0.5, this.below ? 0 : 1).setFlipY(this.below).setDepth(940);
    this.image.on('pointerover', () => (this.hovered = true));
    this.image.on('pointerout', () => (this.hovered = false));
    this.image.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      onUse();
    });
  }

  isNear(point: Point): boolean {
    return Phaser.Math.Distance.BetweenPoints(point, this.spot) < REACH;
  }

  open(): void {
    this.used = true;
    if (this.sprites.open) this.image.setTexture(this.sprites.open);
  }

  close(): void {
    this.image.setTexture(this.sprites.closed);
  }

  /** Whether it has been used yet. */
  get wasUsed(): boolean {
    return this.used;
  }

  /** Updates the glow. The wave goes from 0 to 1 and moves the pulse and the arrow. A pending object pulses under its arrow, and `pending` is whether it still has something to show. */
  update(highlighted: boolean, wave: number, pending: boolean): void {
    const bounce = Math.round(wave * 6);
    this.arrow.setVisible(pending && !highlighted).setY(this.below ? this.at.y + 6 + bounce : this.at.y - this.image.height - 8 - bounce);
    const target = highlighted ? 1 : pending ? 0.45 + 0.55 * wave : 0;
    this.glow.setAlpha(Phaser.Math.Linear(this.glow.alpha, target, 0.2));
  }

  /** Its rectangle in CSS pixels, which is where its window comes from. */
  onScreen(scene: Phaser.Scene): ScreenRect {
    const { zoom, worldView } = scene.cameras.main;
    const scale = zoom * scene.scale.zoom;
    const round = (value: number) => Math.round(value * 10) / 10;
    return {
      x: round((this.at.x - this.image.width / 2 - worldView.x) * scale),
      y: round((this.at.y - this.image.height - worldView.y) * scale),
      width: round(this.image.width * scale),
      height: round(this.image.height * scale),
    };
  }
}
