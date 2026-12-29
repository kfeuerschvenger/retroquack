import Phaser from 'phaser';

const KEY = 'shader-warmup';
/** The picture only has to exist: nothing of it is ever looked at. */
const SIZE = 4;
const HALF = SIZE / 2;
const RADIUS = SIZE / 4;
const LINE_WIDTH = 1;
const INK = 0xffffff;
/** One draw in every so many frames. The frames between are free for the rest of what the office does as it opens, such as painting the characters. */
const FRAMES_PER_DRAW = 4;

/**
 * Draws once with every shader of the office. Phaser compiles a program the first time that it draws with it, which stalls that frame. There is one for flat fills, one for shapes, one for tile sprites and one for each number of textures that share a batch. Tile sprites have one for each number too, and the office only needs that of a single texture, because the floor of the disco is its only tile sprite. They are drawn into a picture that is never shown, a few frames apart, so that the office keeps moving. The shader of the shapes takes several times longer than any other, so it goes first: the first frame of the office is already a long one, and hides it. Phaser compiles its programs again by itself after a lost context, so this runs once. `textureKeys` are textures that are already loaded.
 */
export function warmShaders(scene: Phaser.Scene, textureKeys: readonly string[]): void {
  const { renderer, textures, events } = scene;
  // The Canvas renderer has no shaders.
  if (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)) {return;}
  const picture = textures.addDynamicTexture(KEY, SIZE, SIZE);
  if (!picture) {throw new Error(`The texture ${KEY} already exists`);}
  const shape = scene.make.graphics({}, false).lineStyle(LINE_WIDTH, INK).strokeCircle(HALF, HALF, RADIUS);
  // A batch counts each texture once, and a key without a texture would draw the same stand-in as any other.
  const loaded = [...new Set(textureKeys)].filter((key) => textures.exists(key));
  const together = loaded.slice(0, renderer.renderNodes.maxParallelTextureUnits);
  const tile = together.slice(0, 1);
  const draws: (() => void)[] = [
    () => picture.draw(shape),
    () => picture.fill(INK),
    ...tile.map((key) => () => {
      picture.repeat(key);
    }),
    ...together.map((_key, last) => () => {
      for (const key of together.slice(0, last + 1)) {picture.stamp(key);}
    }),
  ];

  let done = 0;
  let waiting = 0;
  const step = (): void => {
    // Nothing can be compiled until the context is back.
    if (renderer.contextLost) {return;}
    if (waiting > 0) {
      waiting -= 1;
      return;
    }
    waiting = FRAMES_PER_DRAW - 1;
    draws[done]();
    // Each render is a batch of its own, so the stamps of one step never join those of another.
    picture.render();
    done += 1;
    if (done === draws.length) {finish();}
  };
  const finish = (): void => {
    events.off(Phaser.Scenes.Events.UPDATE, step);
    events.off(Phaser.Scenes.Events.SHUTDOWN, finish);
    events.off(Phaser.Scenes.Events.DESTROY, finish);
    shape.destroy();
    textures.remove(KEY);
  };
  events.on(Phaser.Scenes.Events.UPDATE, step);
  events.once(Phaser.Scenes.Events.SHUTDOWN, finish);
  events.once(Phaser.Scenes.Events.DESTROY, finish);
}
