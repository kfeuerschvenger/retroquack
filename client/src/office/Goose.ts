import { DIRECTIONS, facing, type Direction, type Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { es } from '../ui/es.ts';
import { setDepthIfChanged } from './depth.ts';
import { effectsOf } from './Effects.ts';
import { shadowTexture } from './textures.ts';
import { Track } from './Track.ts';
import { GooseTrail, type Emit } from './trails.ts';

const FRAME = 48;
const COLUMNS = 6;
const FEET_ROW = 45;
/** The columns of a row of the sheet of the goose: four of the charge, two of the honk. */
const POSE = { strideA: 0, strideB: 1, strideC: 2, strideD: 3, quiet: 4, loud: 5 };
const STEPS = { chase: [POSE.strideA, POSE.strideB, POSE.strideC, POSE.strideD], honk: [POSE.quiet, POSE.loud] };
const RATES = { chase: 12, honk: 5 };
const SHADOW_WIDTH = 30;
const MIDDLE_HEIGHT = 18;
/** Where its honk is written over it, over everything else, and how long it stays. */
const HONK_LIFT = 46;
const HONK_DEPTH = 950;
const HONK_MS = 1200;

/** Draws the goose. It charges while it moves, and stands honking while it does not. */
export class Goose {
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly track: Track;
  private readonly honk: Phaser.GameObjects.Text;
  private direction: Direction = 'up';
  private position: Point;
  private readonly centre: Point = { x: 0, y: 0 };
  private readonly trail = new GooseTrail();
  private readonly raise: Emit;

  constructor(scene: Phaser.Scene, at: Point) {
    this.position = { x: at.x, y: at.y };
    this.track = new Track(at);
    this.raise = (burst, x, y) => effectsOf(scene).explode(burst, x, y);
    for (const name of ['chase', 'honk'] as const) {
      for (const [row, direction] of DIRECTIONS.entries()) {
        const key = `goose:${name}:${direction}`;
        if (scene.anims.exists(key)) {continue;}
        scene.anims.create({ key, frames: STEPS[name].map((step) => ({ key: 'goose', frame: row * COLUMNS + step })), frameRate: RATES[name], repeat: -1 });
      }
    }
    this.shadow = scene.add.image(at.x, at.y, shadowTexture(scene, SHADOW_WIDTH)).setDepth(1);
    this.sprite = scene.add.sprite(at.x, at.y, 'goose', 0).setOrigin(0.5, FEET_ROW / FRAME).setDepth(at.y);
    this.honk = scene.add
      .text(at.x, at.y - HONK_LIFT, es.goose.honk, { fontFamily: '"Pixelify Sans Variable", monospace', fontSize: '12px', color: '#271920', backgroundColor: '#fdf8ee', padding: { x: 5, y: 2 }, resolution: 4 })
      .setOrigin(0.5, 1)
      .setDepth(HONK_DEPTH);
    scene.time.delayedCall(HONK_MS, () => this.honk.destroy());
  }

  moveTo(target: Point, time: number): void {
    this.track.push(target, time);
  }

  /** The point of the body that a light is centred on. */
  get middle(): Point {
    this.centre.x = this.sprite.x;
    this.centre.y = this.sprite.y - MIDDLE_HEIGHT;
    return this.centre;
  }

  /** `float` is how far over the floor it is drawn, while the shadow stays on it. */
  update(time: number, seconds: number, float: number): void {
    const next = this.track.at(time);
    const dx = next.x - this.position.x;
    const dy = next.y - this.position.y;
    this.position = { x: next.x, y: next.y };
    this.trail.follow(next.x, next.y, seconds, float > 0, this.raise);
    const moving = dx !== 0 || dy !== 0;
    if (moving) {this.direction = facing(dx, dy, this.direction);}
    this.sprite.play(`goose:${moving ? 'chase' : 'honk'}:${this.direction}`, true);
    this.sprite.setPosition(next.x, next.y - float);
    setDepthIfChanged(this.sprite, next.y);
    this.shadow.setPosition(next.x, next.y - 1);
  }

  destroy(): void {
    this.sprite.destroy();
    this.shadow.destroy();
    this.honk.destroy();
  }
}
