import type Phaser from 'phaser';

/** Puts an object at a depth, for what is drawn again on every frame. Phaser sorts the whole display list after any write of a depth, also of the value that it already has, so only a change is written. */
export function setDepthIfChanged(object: Phaser.GameObjects.Components.Depth, depth: number): void {
  if (object.depth !== depth) {object.setDepth(depth);}
}
