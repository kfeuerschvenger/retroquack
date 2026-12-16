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
const FEET = 30 / 32;
const STEPS = { idle: [0, 0, 0, 1], walk: [2, 3, 4, 5], quack: [6, 7, 6, 0] };
const RATES = { idle: 4, walk: 8, quack: 8 };

/** Draws the shared duck. The server decides where it goes and what it does. */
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

  constructor(scene: Phaser.Scene, at: Point, onPoke: () => void) {
    this.scene = scene;
    this.position = { x: at.x, y: at.y };
    this.track = new Track(at);
    for (const name of ['idle', 'walk', 'quack'] as const) {
      DIRECTIONS.forEach((direction, row) => {
        scene.anims.create({
          key: `duck:${name}:${direction}`,
          frames: STEPS[name].map((step) => ({ key: 'duck', frame: row * COLUMNS + step })),
          frameRate: RATES[name],
          repeat: name === 'quack' ? 1 : -1,
        });
      });
    }
    createGlow(scene, 'duck-glow', 'duck', FRAME, FRAME);
    this.shadow = scene.add.image(at.x, at.y, shadowTexture(scene, 20)).setDepth(1);
    this.glow = scene.add.image(at.x, at.y, 'duck-glow', 0).setAlpha(0);
    this.sprite = scene.add.sprite(at.x, at.y, 'duck', 0).setOrigin(0.5, FEET).setInteractive({ useHandCursor: true });
    this.sprite.on('pointerover', () => (this.hovered = true));
    this.sprite.on('pointerout', () => (this.hovered = false));
    this.sprite.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      onPoke();
    });
  }

  moveTo(target: Point, time: number): void {
    this.track.push(target, time);
  }

  act({ action }: DuckEvent): void {
    if (action === 'quack') this.quack();
    else this.spin();
  }

  update(time: number, seconds: number): void {
    const { sprite } = this;
    const next = this.track.at(time);
    const dx = next.x - this.position.x;
    const dy = next.y - this.position.y;
    const speed = Math.hypot(dx, dy) / seconds;
    this.position = { x: next.x, y: next.y };
    this.busy -= seconds;
    if (this.busy <= 0) {
      const walking = speed > 1;
      if (walking) this.direction = facing(dx, dy, this.direction);
      sprite.anims.timeScale = walking ? Math.max(0.6, Math.min(3, speed / STROLL_SPEED)) : 1;
      sprite.play(`duck:${walking ? 'walk' : 'idle'}:${this.direction}`, true);
    }
    this.hop = Math.max(0, this.hop - seconds);
    const { x, y } = this.position;
    const height = Math.round(Math.abs(Math.sin((this.hop / HOP_SECONDS) * Math.PI * 2)) * 12);
    sprite.setPosition(x, y - height).setDepth(y);
    this.shadow.setPosition(x, y - 1);
    this.glow
      .setFrame(sprite.frame.name)
      .setPosition(sprite.x, sprite.y - FRAME * (FEET - 0.5))
      .setDepth(y - 0.5)
      .setAlpha(this.hovered ? 1 : 0);
  }

  /** Hops twice, opens the beak and says its line. */
  private quack(): void {
    this.busy = HOP_SECONDS;
    this.hop = HOP_SECONDS;
    this.sprite.anims.timeScale = 1;
    this.sprite.play(`duck:quack:${this.direction}`);
    const text = this.scene.add
      .text(this.sprite.x, this.sprite.y - 30, es.duck.quack, {
        fontFamily: '"Pixelify Sans Variable", monospace',
        fontSize: '12px',
        color: '#271920',
        backgroundColor: '#fdf8ee',
        padding: { x: 5, y: 2 },
        resolution: 4,
      })
      .setOrigin(0.5, 1)
      .setDepth(950);
    this.scene.tweens.add({ targets: text, y: text.y - 8, duration: 1100, onComplete: () => text.destroy() });
    this.scene.tweens.add({ targets: text, alpha: 0, delay: 750, duration: 350 });
  }

  /** Turns around on the spot, one direction at a time. */
  private spin(): void {
    this.busy = ACT_SECONDS;
    SPIN.forEach((direction, index) =>
      this.scene.time.delayedCall(index * 110, () => {
        this.direction = direction;
        this.sprite.play(`duck:idle:${direction}`);
      }),
    );
  }
}
