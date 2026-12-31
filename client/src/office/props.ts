/** Puts on the floor what stands there for good, and what rests on it. */
import { PROPS, type Prop } from '@retroquack/shared';
import type Phaser from 'phaser';
import { castShadow } from './shadows.ts';

/** A prop and the picture that shows it, for who changes its frame later. */
export interface PlacedProp {
  prop: Prop;
  image: Phaser.GameObjects.Image;
}

export function addProps(scene: Phaser.Scene): PlacedProp[] {
  return PROPS.map((prop) => {
    const image = scene.add.image(prop.x, prop.y, prop.sprite, prop.frame).setOrigin(0.5, 1).setDepth(prop.y + (prop.lift ?? 0));
    if (prop.shadow) {castShadow(scene, prop, prop.shadow, image.height);}
    return { prop, image };
  });
}
