import type Phaser from 'phaser';
import { es } from '../ui/es.ts';
import { DIRECTIONS, facing, type Direction } from './characters.ts';
import { FLOOR_BOUNDS } from './layout.ts';
import type { Floor, Point } from './path.ts';
import { createGlow, shadowTexture } from './textures.ts';

const SPEED = 38;
const COLUMNS = 8;
const FRAME = 32;
const FEET = 30 / 32;
const STEPS = { idle: [0, 0, 0, 1], walk: [2, 3, 4, 5], quack: [6, 7, 6, 0] };
const RATES = { idle: 4, walk: 8, quack: 8 };

/** A duck that wanders around the office, stops to think, and quacks when it feels like it or when someone clicks it. */
export class Duck {
  private readonly scene: Phaser.Scene;
  private readonly floor: Floor;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Image;
  private direction: Direction = 'down';
  private path: Point[] = [];
  private rest = 1;
  private hovered = false;

  constructor(scene: Phaser.Scene, floor: Floor, at: Point) {
    this.scene = scene;
    this.floor = floor;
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
      this.quack();
    });
  }

  update(seconds: number): void {
    const { sprite } = this;
    if (this.path.length > 0) this.walk(SPEED * seconds);
    else if ((this.rest -= seconds) <= 0) this.decide();
    sprite.setDepth(sprite.y);
    this.shadow.setPosition(sprite.x, sprite.y - 1);
    this.glow
      .setFrame(sprite.frame.name)
      .setPosition(sprite.x, sprite.y - FRAME * (FEET - 0.5))
      .setDepth(sprite.y - 0.5)
      .setAlpha(this.hovered ? 1 : 0);
  }

  /** Stops, opens the beak and says its line. */
  private quack(): void {
    this.path = [];
    this.rest = 1.6;
    this.sprite.play(`duck:quack:${this.direction}`).chain(`duck:idle:${this.direction}`);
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

  private decide(): void {
    if (Math.random() < 0.2) {
      this.quack();
      return;
    }
    const { left, top, right, bottom } = FLOOR_BOUNDS;
    const angle = Math.random() * Math.PI * 2;
    const distance = 40 + Math.random() * 120;
    const target = {
      x: Math.min(right, Math.max(left, this.sprite.x + Math.cos(angle) * distance)),
      y: Math.min(bottom, Math.max(top, this.sprite.y + Math.sin(angle) * distance)),
    };
    this.path = this.floor.findPath(this.sprite, target);
    this.rest = 0.5;
  }

  private walk(step: number): void {
    const { sprite } = this;
    const target = this.path[0];
    const dx = target.x - sprite.x;
    const dy = target.y - sprite.y;
    const distance = Math.hypot(dx, dy);
    this.direction = facing(dx, dy, this.direction);
    if (distance > step) {
      sprite.setPosition(sprite.x + (dx / distance) * step, sprite.y + (dy / distance) * step);
      sprite.play(`duck:walk:${this.direction}`, true);
      return;
    }
    sprite.setPosition(target.x, target.y);
    this.path.shift();
    if (this.path.length === 0) {
      this.rest = 1 + Math.random() * 2.5;
      sprite.play(`duck:idle:${this.direction}`);
    }
  }
}
