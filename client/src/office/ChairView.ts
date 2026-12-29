import type { Direction, Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { setDepthIfChanged } from './depth.ts';
import type { Furniture } from './Furniture.ts';

/** How far over a chair with a rider its label goes, to stay clear of their head and name. */
const RIDER_HEADROOM = 40;

/** How the chair looks: the object itself behind its rider, and its backrest over a rider who faces away. */
export class ChairView {
  private readonly chair: Furniture;
  private readonly back: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, chair: Furniture) {
    this.chair = chair;
    this.back = scene.add.image(0, 0, 'chair-back').setOrigin(0.5, 1).setVisible(false);
  }

  /** Draws it where it is. `rider` faces a way, or is null while it is parked, which shows it from the front. */
  draw(at: Point, rider: Direction | null, height: number): void {
    const facing = rider ?? 'down';
    this.chair.moveTo(at, `chair-${facing}`, height, rider === null ? 0 : RIDER_HEADROOM);
    this.back.setVisible(rider === 'up').setPosition(at.x, at.y - height);
    setDepthIfChanged(this.back, at.y + 0.5);
  }
}
