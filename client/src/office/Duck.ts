import { DIRECTIONS, facing, type Direction, type DuckEvent, type Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { es } from '../ui/es.ts';
import { createGlow, shadowTexture } from './textures.ts';
import { Track } from './Track.ts';

/** The speed at which the walking animation looks natural, in pixels per second. */
const STROLL_SPEED = 62;
const SPIN: readonly Direction[] = ['left', 'up', 'right', 'down'];
const HOP_SECONDS = 0.6;
const ACT_SECONDS = 0.9;
const COLUMNS = 8;
const FRAME = 32;
const FEET_ROW = 30;
const FEET = FEET_ROW / FRAME;
/** The frames of a row of the sheet of the duck, by what each one shows. */
const POSE = { stand: 0, blink: 1, stepA: 2, stepB: 3, stepC: 4, stepD: 5, beak: 6, beakWide: 7 };
const STEPS = {
  idle: [POSE.stand, POSE.stand, POSE.stand, POSE.blink],
  walk: [POSE.stepA, POSE.stepB, POSE.stepC, POSE.stepD],
  quack: [POSE.beak, POSE.beakWide, POSE.beak, POSE.stand],
};
/** The width of the shadow under the duck. */
const SHADOW_WIDTH = 20;
/** How much faster or slower than the natural pace the walk may play. */
const MIN_WALK_SCALE = 0.6;
const MAX_WALK_SCALE = 3;
/** How high the duck rises in a hop, in pixels. */
const HOP_HEIGHT = 12;
/** How high the middle of the duck is over its feet. */
const MIDDLE_HEIGHT = 12;
/** Where the line of a quack sits over the duck, and the depth that keeps it over everything else. */
const QUACK_LIFT = 30;
const QUACK_DEPTH = 950;
/** The time between one turn of a spin and the next. */
const SPIN_STEP_MS = 110;
const RATES = { idle: 4, walk: 8, quack: 8 };

/** Draws one duck. The server decides where it goes and what it does. */
export class Duck {
  private readonly scene: Phaser.Scene;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly track: Track;
  private direction: Direction = 'down';
  private position: Point;
  /** Seconds left of the current hop, which lifts the sprite off its shadow. */
  private hop = 0;
  /** Seconds left of a quack or a spin, which the idle animation must not interrupt. */
  private busy = 0;
  private hovered = false;
  private takesPokes = true;
  private readonly centre: Point = { x: 0, y: 0 };

  constructor(scene: Phaser.Scene, at: Point, onPoke: () => void) {
    this.scene = scene;
    this.position = { x: at.x, y: at.y };
    this.track = new Track(at);
    for (const name of ['idle', 'walk', 'quack'] as const) {
      for (const [row, direction] of DIRECTIONS.entries()) {
        const key = `duck:${name}:${direction}`;
        // The animations and the glow belong to the game, so the first duck makes them for all.
        if (scene.anims.exists(key)) {continue;}
        scene.anims.create({
          key,
          frames: STEPS[name].map((step) => ({ key: 'duck', frame: row * COLUMNS + step })),
          frameRate: RATES[name],
          repeat: name === 'quack' ? 1 : -1,
        });
      }
    }
    if (!scene.textures.exists('duck-glow')) {createGlow(scene, 'duck-glow', 'duck', FRAME, FRAME);}
    this.shadow = scene.add.image(at.x, at.y, shadowTexture(scene, SHADOW_WIDTH)).setDepth(1);
    this.glow = scene.add.image(at.x, at.y, 'duck-glow', 0).setAlpha(0);
    this.sprite = scene.add.sprite(at.x, at.y, 'duck', 0).setOrigin(0.5, FEET).setInteractive({ useHandCursor: true });
    this.sprite.on('pointerover', () => (this.hovered = true));
    this.sprite.on('pointerout', () => (this.hovered = false));
    this.sprite.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      onPoke();
    });
  }

  /** Whether a poke would do something now. Only then does it glow, show the hand and take the click, which otherwise goes to the floor under it. */
  get pokeable(): boolean {
    return this.takesPokes;
  }

  set pokeable(value: boolean) {
    if (value === this.takesPokes) {return;}
    this.takesPokes = value;
    if (value) {
      this.sprite.setInteractive();
      return;
    }
    this.hovered = false;
    this.sprite.disableInteractive(true);
  }

  moveTo(target: Point, time: number): void {
    this.track.push(target, time);
  }

  act({ action }: DuckEvent): void {
    if (action === 'quack') {this.quack();}
    else {this.spin();}
  }

  /** The point of the body that a light is centred on. */
  get middle(): Point {
    this.centre.x = this.sprite.x;
    this.centre.y = this.sprite.y - MIDDLE_HEIGHT;
    return this.centre;
  }

  /** `float` is how far over the floor it is drawn, while the shadow stays on it. */
  update(time: number, seconds: number, float = 0): void {
    const { sprite } = this;
    const next = this.track.at(time);
    const dx = next.x - this.position.x;
    const dy = next.y - this.position.y;
    const speed = Math.hypot(dx, dy) / seconds;
    this.position = { x: next.x, y: next.y };
    this.busy -= seconds;
    if (this.busy <= 0) {
      const walking = speed > 1;
      if (walking) {this.direction = facing(dx, dy, this.direction);}
      sprite.anims.timeScale = walking ? Math.max(MIN_WALK_SCALE, Math.min(MAX_WALK_SCALE, speed / STROLL_SPEED)) : 1;
      sprite.play(`duck:${walking ? 'walk' : 'idle'}:${this.direction}`, true);
    }
    this.hop = Math.max(0, this.hop - seconds);
    const { x, y } = this.position;
    const height = Math.round(Math.abs(Math.sin((this.hop / HOP_SECONDS) * Math.PI * 2)) * HOP_HEIGHT);
    sprite.setPosition(x, y - height - float).setDepth(y);
    this.shadow.setPosition(x, y - 1);
    this.glow
      .setFrame(sprite.frame.name)
      .setPosition(sprite.x, sprite.y - FRAME * (FEET - 0.5))
      .setDepth(y - 0.5)
      .setAlpha(this.hovered ? 1 : 0);
  }

  /** Takes it off the floor. */
  destroy(): void {
    this.sprite.destroy();
    this.glow.destroy();
    this.shadow.destroy();
  }

  /** Hops twice, opens the beak and says its line. */
  private quack(): void {
    this.busy = HOP_SECONDS;
    this.hop = HOP_SECONDS;
    this.sprite.anims.timeScale = 1;
    this.sprite.play(`duck:quack:${this.direction}`);
    const text = this.scene.add
      .text(this.sprite.x, this.sprite.y - QUACK_LIFT, es.duck.quack, {
        fontFamily: '"Pixelify Sans Variable", monospace',
        fontSize: '12px',
        color: '#271920',
        backgroundColor: '#fdf8ee',
        padding: { x: 5, y: 2 },
        resolution: 4,
      })
      .setOrigin(0.5, 1)
      .setDepth(QUACK_DEPTH);
    this.scene.tweens.add({ targets: text, y: text.y - 8, duration: 1100, onComplete: () => text.destroy() });
    this.scene.tweens.add({ targets: text, alpha: 0, delay: 750, duration: 350 });
  }

  /** Turns around on the spot, one direction at a time. */
  private spin(): void {
    this.busy = ACT_SECONDS;
    for (const [index, direction] of SPIN.entries()) {
      this.scene.time.delayedCall(index * SPIN_STEP_MS, () => {
        // The duck may have left the floor since.
        if (!this.sprite.active) {return;}
        this.direction = direction;
        this.sprite.play(`duck:idle:${direction}`);
      });
    }
  }
}
