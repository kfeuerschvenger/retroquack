import { canThrowAt, THROW_REACH, type Point, type ServerMessages, type ThrowKind } from '@retroquack/shared';
import type Phaser from 'phaser';
import { throwRefusal } from '../objects/throwables.ts';
import { throwPose, type ThrowPose } from './throwArc.ts';

/** The pictures of each thing that can be thrown: in the air, and on whom it hit. */
const PICTURES: Record<ThrowKind, { flying: string; splat: string }> = {
  paper: { flying: 'paper-ball', splat: 'splat-paper' },
  tomato: { flying: 'tomato', splat: 'splat-tomato' },
};
export const THROW_SPRITES: readonly string[] = Object.values(PICTURES).flatMap(({ flying, splat }) => [flying, splat]);

/** Throws are drawn over the furniture and under the names. */
const THROW_DEPTH = 944;
/** The reach and the landing mark of aim mode lie on the floor, in the pale yellow and the ink of the office. */
const AIM_DEPTH = 2;
const AIM_COLOUR = 0xfff09a;
const INK = 0x271920;
const AIM_MARK_RADIUS = 8;
/** The lines of the reach and of the mark: their widths and how opaque they are. A mark that cannot throw yet is dim. */
const REACH_WIDTH = 1;
const REACH_ALPHA = 0.6;
const MARK_EDGE_WIDTH = 3;
const MARK_EDGE_ALPHA = 0.8;
const MARK_WIDTH = 1;
const MARK_ALPHA = 1;
const COOLING_ALPHA = 0.25;

/** What aim mode shows: who throws, where it would land and whether the wait of the last throw still runs. */
export interface AimShown {
  from: Point;
  target: Point;
  cooling: boolean;
}

interface Flying {
  thrown: ServerMessages['thrown'];
  startedAt: number;
  image: Phaser.GameObjects.Image;
}

/** The throws on screen and the marks of aim mode. */
export class ThrowView {
  private readonly scene: Phaser.Scene;
  private readonly aimLayer: Phaser.GameObjects.Graphics;
  private flying: Flying[] = [];
  private aiming = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.aimLayer = scene.add.graphics().setDepth(AIM_DEPTH);
  }

  /** Starts to draw a throw that the server let through. */
  launch(thrown: ServerMessages['thrown'], now: number): void {
    const image = this.scene.add.image(thrown.from.x, thrown.from.y, PICTURES[thrown.kind].flying).setDepth(THROW_DEPTH).setVisible(false);
    this.flying.push({ thrown, startedAt: now, image });
  }

  /** Moves every throw to where it is now, and lets go of those that are over. `chestOf` says where the person who was hit is drawn. */
  update(now: number, reducedMotion: boolean, chestOf: (session: string) => Point | undefined): void {
    this.flying = this.flying.filter((item) => this.draw(item, throwPose(item.thrown, now - item.startedAt, reducedMotion), chestOf));
  }

  /** Everything in the air and every splat vanishes. */
  clear(): void {
    for (const { image } of this.flying) {image.destroy();}
    this.flying = [];
  }

  /** Clears everything when the room turns quiet for throws, in focus mode or during private writing. */
  quiet(focus: boolean, phase: string): void {
    if (throwRefusal(focus, phase) !== null) {this.clear();}
  }

  /** Shows how far a throw reaches and where it would land, or nothing outside aim mode. */
  showAim(shown: AimShown | null): void {
    if (!shown) {
      if (this.aiming) {this.aimLayer.clear();}
      this.aiming = false;
      return;
    }
    this.aiming = true;
    const layer = this.aimLayer.clear();
    const { from, target, cooling } = shown;
    layer.lineStyle(REACH_WIDTH, AIM_COLOUR, REACH_ALPHA).strokeCircle(from.x, from.y, THROW_REACH);
    if (!canThrowAt(from, target)) {return;}
    layer.lineStyle(MARK_EDGE_WIDTH, INK, cooling ? COOLING_ALPHA : MARK_EDGE_ALPHA).strokeCircle(target.x, target.y, AIM_MARK_RADIUS);
    layer.lineStyle(MARK_WIDTH, AIM_COLOUR, cooling ? COOLING_ALPHA : MARK_ALPHA).strokeCircle(target.x, target.y, AIM_MARK_RADIUS);
  }

  /** Draws one throw, and answers whether it is still to be drawn. */
  private draw({ thrown, image }: Flying, pose: ThrowPose, chestOf: (session: string) => Point | undefined): boolean {
    if (pose.stage === 'flight') {
      image.setPosition(pose.x, pose.y).setVisible(true);
      return true;
    }
    const chest = pose.stage === 'splat' && thrown.hit !== null ? chestOf(thrown.hit) : undefined;
    if (pose.stage === 'done' || !chest) {
      image.destroy();
      return false;
    }
    image.setTexture(PICTURES[thrown.kind].splat).setPosition(chest.x, chest.y).setScale(pose.scale).setVisible(true);
    return true;
  }
}
