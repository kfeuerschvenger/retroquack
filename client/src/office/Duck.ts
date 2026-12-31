import { DIRECTIONS, facing, type Direction, type DuckEvent, type Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { es } from '../ui/es.ts';
import { setDepthIfChanged } from './depth.ts';
import type { Doze } from './ambientFrames.ts';
import { DozingLook } from './DozingLook.ts';
import { arrivalPose, dropHeight, landsBetween, LEAVE_MS, leaveAlpha, type Arrival } from './duckRain.ts';
import { effectsOf } from './Effects.ts';
import { Shadow } from './shadows.ts';
import { createGlow } from './textures.ts';
import { Track } from './Track.ts';
import { DuckTrail, type Emit } from './trails.ts';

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
/** The width of the shadow under the duck, and how tall a duck stands. */
const SHADOW_WIDTH = 20;
const STANDING_HEIGHT = 22;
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

/** Over the furniture while it falls. */
const FALL_DEPTH = 940;

/** Draws one duck. The server decides where it goes and what it does. */
export class Duck {
  private readonly scene: Phaser.Scene;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly shadow: Shadow;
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
  /** Whether it fell with a duck rain, and so fades out when it leaves. */
  rain = false;
  private arrival: Arrival | null = null;
  /** How far over its landing spot the fall starts. */
  private drop = 0;
  private leftAt: number | null = null;
  private readonly trail = new DuckTrail();
  private readonly raise: Emit = (burst, x, y) => effectsOf(this.scene).explode(burst, x, y);
  private drawnAt = Number.NEGATIVE_INFINITY;
  /** Set while it sleeps. */
  private dozing: DozingLook | null = null;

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
    this.shadow = new Shadow(scene, at, SHADOW_WIDTH, STANDING_HEIGHT);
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

  /** Sleeps where the state says that it lies, or wakes when there is no such place. */
  nap(at: Point | null): void {
    if ((at === null) === (this.dozing === null)) {return;}
    if (at) {
      this.busy = 0;
      this.hop = 0;
      this.dozing = new DozingLook(this.scene, this.sprite, this.glow, at);
    } else {
      this.dozing?.wake();
      this.dozing = null;
    }
  }

  /** Breathes and dreams, while it sleeps. */
  doze(doze: Doze): void {
    this.dozing?.show(doze);
  }

  moveTo(target: Point, time: number): void {
    this.track.push(target, time);
  }

  act({ action }: DuckEvent): void {
    if (action === 'quack') {
      // The message is heard before the state that says that it woke arrives.
      this.nap(null);
      this.trail.quacked();
      this.quack();
    } else {this.spin();}
  }

  /** Makes it show up with a fall from over the view, or a fade, from a time of the browser on. */
  arrive(arrival: Arrival): void {
    this.arrival = arrival;
    this.drop = dropHeight(this.position.y, this.scene.cameras.main.worldView.y);
    this.sprite.setAlpha(0);
    this.shadow.setAlpha(0);
  }

  /** Starts to fade it out. It stays drawn until it is `gone`. */
  leave(time: number): void {
    this.leftAt = time;
  }

  gone(time: number): boolean {
    return this.leftAt !== null && time - this.leftAt >= LEAVE_MS;
  }

  /** Where it stands on the floor, as it is drawn. */
  get floor(): Point {
    return this.position;
  }

  /** The point of the body that a light is centred on. */
  get middle(): Point {
    this.centre.x = this.sprite.x;
    this.centre.y = this.sprite.y - MIDDLE_HEIGHT;
    return this.centre;
  }

  /** Walks or stands, as fast as it moves. */
  private gait(dx: number, dy: number, speed: number): void {
    const { sprite } = this;
    const walking = speed > 1;
    if (walking) {this.direction = facing(dx, dy, this.direction);}
    sprite.anims.timeScale = walking ? Math.max(MIN_WALK_SCALE, Math.min(MAX_WALK_SCALE, speed / STROLL_SPEED)) : 1;
    sprite.play(`duck:${walking ? 'walk' : 'idle'}:${this.direction}`, true);
  }

  /** `float` is how far over the floor it is drawn, while the shadow stays on it. */
  update(time: number, seconds: number, float = 0): void {
    const { sprite } = this;
    const next = this.track.at(time);
    const dx = next.x - this.position.x;
    const dy = next.y - this.position.y;
    const speed = Math.hypot(dx, dy) / seconds;
    this.position = { x: next.x, y: next.y };
    this.trail.follow(next.x, next.y, seconds, float > 0, this.raise);
    if (landsBetween(this.arrival, this.drawnAt, time)) {this.raise('landing', next.x, next.y);}
    this.drawnAt = time;
    this.busy -= seconds;
    if (this.busy <= 0 && !this.dozing) {this.gait(dx, dy, speed);}
    this.hop = Math.max(0, this.hop - seconds);
    const { x, y } = this.position;
    const height = Math.round(Math.abs(Math.sin((this.hop / HOP_SECONDS) * Math.PI * 2)) * HOP_HEIGHT);
    const lift = this.enter(time);
    sprite.setPosition(x, y - height - float - lift);
    setDepthIfChanged(sprite, lift > 0 ? FALL_DEPTH : y);
    this.shadow.moveTo(x, y, this.hop > 0 || float > 0 || lift > 0);
    this.glow
      .setFrame(sprite.frame.name)
      .setPosition(sprite.x, sprite.y - FRAME * (FEET - 0.5))
      .setAlpha(this.hovered ? 1 : 0);
    setDepthIfChanged(this.glow, y - 0.5);
    this.dozing?.follow(sprite);
  }

  /** Takes it off the floor. */
  destroy(): void {
    this.dozing?.destroy();
    this.sprite.destroy();
    this.glow.destroy();
    this.shadow.destroy();
  }

  /** Applies the arrival and the leaving of a rain duck, and answers how far over the floor the arrival holds it. */
  private enter(time: number): number {
    if (!this.arrival && this.leftAt === null) {return 0;}
    const { lift, alpha } = arrivalPose(this.arrival, time, this.drop);
    const shown = alpha * leaveAlpha(this.leftAt, time);
    this.sprite.setAlpha(shown);
    this.shadow.setAlpha(shown);
    return lift;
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
        // The duck may have left the floor since, or dozed off.
        if (!this.sprite.active || this.dozing) {return;}
        this.direction = direction;
        this.sprite.play(`duck:idle:${direction}`);
      });
    }
  }
}
