/** Directions in the row order of every character and duck sheet. */
export const DIRECTIONS = ['up', 'left', 'down', 'right'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** The description of the imported layers, written by `tools/pixelart/lpc_import.py`. */
export interface LayerManifest {
  frame: number;
  columns: number;
  animations: Record<string, number>;
  layers: Record<string, { file: string; z: number }>;
}

/** The layers each character wears. */
export const OUTFITS = {
  player: ['body-female-light', 'head-female-light', 'ponytail-front-redhead', 'ponytail-back-redhead', 'round-glasses', 'cardigan-teal', 'formal-pants-thin-charcoal', 'shoes-thin-brown'],
  knight: ['body-male-olive', 'head-male-olive', 'messy-black', 'nasal-helmet-steel', 'undershirt-charcoal', 'plate-torso-steel', 'pauldrons-slate', 'hose-charcoal', 'plate-feet-steel'],
  wizard: ['body-male-brown', 'head-male-brown', 'beard-white', 'wizard-hat-purple', 'polo-orange', 'pants-navy', 'shoes-black'],
} as const;

export type CharacterId = keyof typeof OUTFITS;

/** Sorts layers from the one at the back to the one at the front. */
export function drawOrder(layers: readonly string[], manifest: LayerManifest): string[] {
  return layers
    .map((name) => {
      const layer = manifest.layers[name];
      if (!layer) throw new Error(`Unknown character layer: ${name}`);
      return { name, z: layer.z };
    })
    .sort((a, b) => a.z - b.z)
    .map(({ name }) => name);
}

/** The position of an animation frame in a packed sheet, counted from left to right and top to bottom. */
export function frameIndex(manifest: LayerManifest, animation: string, direction: Direction, step: number): number {
  const block = Object.keys(manifest.animations).indexOf(animation);
  if (block < 0 || step >= manifest.animations[animation]) throw new Error(`Unknown frame: ${animation} ${step}`);
  return (block * DIRECTIONS.length + DIRECTIONS.indexOf(direction)) * manifest.columns + step;
}

/** The direction that best matches a movement. The current one wins ties, so diagonals do not flicker. */
export function facing(dx: number, dy: number, current: Direction): Direction {
  if (dx === 0 && dy === 0) return current;
  const horizontal = dx < 0 ? 'left' : 'right';
  const vertical = dy < 0 ? 'up' : 'down';
  const isDiagonal = Math.abs(Math.abs(dx) - Math.abs(dy)) < 0.2 * Math.hypot(dx, dy);
  if (isDiagonal && (current === horizontal || current === vertical)) return current;
  return Math.abs(dx) > Math.abs(dy) ? horizontal : vertical;
}
