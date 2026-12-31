import type { Direction, Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { chairFrame } from './chairSheet.ts';
import { setDepthIfChanged } from './depth.ts';
import type { Furniture } from './Furniture.ts';

/** How far over a chair with a rider its label goes, to stay clear of their head and name. */
const RIDER_HEADROOM = 40;

/** How one chair looks: the object itself behind its rider, and its backrest over a rider who faces away. */
export class ChairView {
  private readonly chair: Furniture;
  private readonly row: number;
  private readonly back: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, chair: Furniture, row: number) {
    this.chair = chair;
    this.row = row;
    this.back = scene.add.image(0, 0, 'chairs', chairFrame(row, 'backrest')).setOrigin(0.5, 1).setVisible(false);
  }

  /** How far down the seat has given, which its rider goes along with. */
  get sink(): number {
    return this.chair.sink;
  }

  /** Draws it where it is. `rider` faces a way, or is null while it is parked, which shows it from the front. */
  draw(at: Point, rider: Direction | null, height: number): void {
    this.chair.moveTo(at, chairFrame(this.row, rider ?? 'down'), height, rider === null ? 0 : RIDER_HEADROOM, rider !== null);
    this.back.setVisible(rider === 'up').setPosition(at.x, at.y - height + this.chair.sink);
    setDepthIfChanged(this.back, at.y + 0.5);
  }
}
