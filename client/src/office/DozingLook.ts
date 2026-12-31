/** How a duck looks while it sleeps: settled on its belly, breathing, with a "z" over it. It borrows the sprite and the glow of the duck, and gives them back when it wakes. */
import { WORLD, type Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import type { Doze } from './ambientFrames.ts';
import { createGlow } from './textures.ts';

const FRAME = 32;
const GLOW = 'duck-sleep-glow';
const Z_WIDTH = 16;
/** Where the "z" starts from the feet of the duck, on the side of its tail or, turned round, on the other. */
const Z_ASIDE = 4;
const Z_UP = 42;

export class DozingLook {
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly z: Phaser.GameObjects.Image;
  /** The drawing faces right, and is turned round for a duck in the right half of the office, so that it always faces the middle. It comes from where the duck lies, which every page knows alike. */
  private readonly turned: boolean;

  constructor(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, glow: Phaser.GameObjects.Image, at: Point) {
    this.sprite = sprite;
    this.glow = glow;
    this.turned = at.x > WORLD.width / 2;
    if (!scene.textures.exists(GLOW)) {createGlow(scene, GLOW, 'duck-sleep', FRAME, FRAME);}
    sprite.anims.stop();
    sprite.setTexture('duck-sleep', 0).setFlipX(this.turned);
    glow.setTexture(GLOW, 0).setFlipX(this.turned);
    this.z = scene.add.image(sprite.x, sprite.y, 'sleep-z', 0).setOrigin(0).setVisible(false);
  }

  /** Keeps the "z" by the duck, at the depth of what stands where it does. */
  follow({ x, y }: Point): void {
    this.z.setPosition(x + (this.turned ? -Z_ASIDE - Z_WIDTH : Z_ASIDE), y - Z_UP).setDepth(y);
  }

  show({ breath, z }: Doze): void {
    if (Number(this.sprite.frame.name) !== breath) {this.sprite.setFrame(breath);}
    this.z.setVisible(z !== null);
    if (z !== null) {this.z.setFrame(z);}
  }

  wake(): void {
    this.sprite.setTexture('duck', 0).setFlipX(false);
    this.glow.setTexture('duck-glow', 0).setFlipX(false);
    this.destroy();
  }

  destroy(): void {
    this.z.destroy();
  }
}
