import { DEFAULT_LOOK, DIRECTIONS, lookSchema, type Look } from '@retroquack/shared';
import type Phaser from 'phaser';
import { inTurn, OFFICE_ANIMATIONS, officeFrameIndex, paintOfficeCharacter } from './paint.ts';
import { addSheet } from './textures.ts';

/** How each animation plays, in the frames of a sheet of the office. */
const WALK_FRAMES = 8;
export const STEPS: Record<(typeof OFFICE_ANIMATIONS)[number], readonly number[]> = {
  idle: [0, 0, 0, 1],
  // The walk cycle is every frame of the row after the standing one.
  walk: Array.from({ length: WALK_FRAMES }, (_, index) => index + 1),
  emote: [0, 1, 2, 2, 1, 2, 2, 2, 0],
  // The last frame of the row is the one that sits on a chair.
  sit: [2],
};
const RATES = { idle: 3, walk: 11, emote: 5, sit: 1 };

interface Entry {
  key: string;
  /** How many people wear this look now, or are waiting for it. */
  holders: number;
  ready: Promise<string>;
}

/**
 * The textures of the looks in the office. Two people who dress the same share one texture and one set of animations, so a team that arrives together paints each look once and holds it once. A texture goes away when nobody wears it.
 */
export class LookTextures {
  private readonly entries = new Map<string, Entry>();
  private readonly scene: Phaser.Scene;
  private created = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /**
   * Starts wearing a look, and resolves to the key of its texture once it is drawn. It rejects when a sheet did not download, and then nothing is held. Each call that resolved must be paired with `release`, also when its caller no longer needs the texture.
   */
  async acquire(text: string): Promise<string> {
    let entry = this.entries.get(text);
    if (!entry) {
      this.created += 1;
      const created: Entry = { key: `look:${this.created}`, holders: 0, ready: Promise.resolve('') };
      created.ready = this.paint(text, created);
      this.entries.set(text, created);
      entry = created;
    }
    entry.holders += 1;
    try {
      return await entry.ready;
    } catch (error) {
      entry.holders -= 1;
      throw error;
    }
  }

  /** Stops wearing a look. The last one to stop removes its texture. */
  release(text: string): void {
    const entry = this.entries.get(text);
    if (!entry) {return;}
    entry.holders -= 1;
    if (entry.holders > 0) {return;}
    this.entries.delete(text);
    this.remove(entry.key);
  }

  private async paint(text: string, entry: Entry): Promise<string> {
    try {
      const canvas = await paintOfficeCharacter(readLook(text));
      // Adding the texture and its 16 animations is a piece of work of its own, taken in turn with the drawing of the others. Whoever waits for the look holds it, so it cannot be released before this ends.
      await inTurn(() => {
        addSheet(this.scene, entry.key, canvas);
        this.createAnimations(entry.key);
      });
      return entry.key;
    } catch (error) {
      if (this.entries.get(text) === entry) {this.entries.delete(text);}
      throw error;
    }
  }

  private createAnimations(key: string): void {
    for (const animation of OFFICE_ANIMATIONS) {
      for (const direction of DIRECTIONS) {
        this.scene.anims.create({
          key: `${key}:${animation}:${direction}`,
          frames: STEPS[animation].map((step) => ({ key, frame: officeFrameIndex(animation, direction, step) })),
          frameRate: RATES[animation],
          repeat: animation === 'emote' ? 0 : -1,
        });
      }
    }
  }

  private remove(key: string): void {
    for (const animation of OFFICE_ANIMATIONS) {for (const direction of DIRECTIONS) {this.scene.anims.remove(`${key}:${animation}:${direction}`);}}
    if (this.scene.textures.exists(key)) {this.scene.textures.remove(key);}
  }
}

const POOLS = new WeakMap<Phaser.Scene, LookTextures>();

/** The textures of the looks of a scene. */
export function looksOf(scene: Phaser.Scene): LookTextures {
  let pool = POOLS.get(scene);
  if (!pool) {
    pool = new LookTextures(scene);
    POOLS.set(scene, pool);
  }
  return pool;
}

/** Reads a shared look. A server with a newer catalogue could send one that this page cannot draw. */
export function readLook(text: string): Look {
  try {
    return lookSchema.parse(JSON.parse(text));
  } catch {
    return DEFAULT_LOOK;
  }
}
