import { CATALOGUE, DIRECTIONS, paintedLayers, type Animation, type Direction, type Look, type Ramp } from '@retroquack/shared';

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

const { frame: FRAME, columns: COLUMNS, animations: ANIMATIONS } = CATALOGUE;
const ROWS = Object.keys(ANIMATIONS).length * DIRECTIONS.length;
export const SHEET: Area = { x: 0, y: 0, width: COLUMNS * FRAME, height: ROWS * FRAME };

const sheets = new Map<string, Promise<HTMLImageElement>>();

/** Loads a sheet once. A failed download is forgotten, so the next use tries again. */
function loadSheet(file: string): Promise<HTMLImageElement> {
  const known = sheets.get(file);
  if (known) return known;
  const image = new Image();
  image.src = `/assets/lpc/${file}`;
  const loading = image.decode().then(() => image);
  sheets.set(file, loading);
  loading.catch(() => sheets.delete(file));
  return loading;
}

/** The position of an animation frame in a sheet, counted from left to right and top to bottom. */
export function frameIndex(animation: Animation, direction: Direction, step: number): number {
  const block = Object.keys(ANIMATIONS).indexOf(animation);
  if (step >= ANIMATIONS[animation]) throw new Error(`Unknown frame: ${animation} ${step}`);
  return (block * DIRECTIONS.length + DIRECTIONS.indexOf(direction)) * COLUMNS + step;
}

/** The area of a frame in a sheet. */
export function frameArea(animation: Animation, direction: Direction, step: number): Area {
  const index = frameIndex(animation, direction, step);
  return { x: (index % COLUMNS) * FRAME, y: Math.floor(index / COLUMNS) * FRAME, width: FRAME, height: FRAME };
}

/** The four rows of an animation, one for each direction. */
export function animationArea(animation: Animation): Area {
  return { x: 0, y: frameArea(animation, 'up', 0).y, width: SHEET.width, height: DIRECTIONS.length * FRAME };
}

/**
 * Draws a character into a canvas the size of the area. A whole sheet takes long enough to be noticed when several people enter at once, so it pauses after each layer.
 */
export async function paintCharacter(look: Look, area: Area = SHEET): Promise<HTMLCanvasElement> {
  const layers = paintedLayers(look);
  const images = await Promise.all(layers.map((layer) => loadSheet(layer.file)));
  const result = createCanvas(area);
  const scratch = createCanvas(area);
  const pen = scratch.getContext('2d', { willReadFrequently: true })!;
  const target = result.getContext('2d')!;
  for (const [index, { ramps }] of layers.entries()) {
    pen.clearRect(0, 0, area.width, area.height);
    pen.drawImage(images[index], -area.x, -area.y);
    if (ramps.length > 0) {
      const pixels = pen.getImageData(0, 0, area.width, area.height);
      recolour(pixels.data, ramps);
      pen.putImageData(pixels, 0, 0);
    }
    target.drawImage(scratch, 0, 0);
    if (area === SHEET) await new Promise((resolve) => setTimeout(resolve));
  }
  return result;
}

/** Replaces the colours of each ramp. The source art has colours that are one unit off, so the neighbours count as well. */
export function recolour(data: Uint8ClampedArray, ramps: readonly Ramp[]): void {
  const replacements = new Map<number, number>();
  for (const { from, to } of ramps) {
    from.forEach((colour, index) => {
      const source = parse(colour);
      const target = parse(to[index]);
      for (let red = -1; red <= 1; red += 1) {
        for (let green = -1; green <= 1; green += 1) {
          for (let blue = -1; blue <= 1; blue += 1) {
            const key = source + red * 0x10000 + green * 0x100 + blue;
            if (!replacements.has(key)) replacements.set(key, target);
          }
        }
      }
    });
  }
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] === 0) continue;
    const target = replacements.get(data[index] * 0x10000 + data[index + 1] * 0x100 + data[index + 2]);
    if (target === undefined) continue;
    data[index] = target >> 16;
    data[index + 1] = (target >> 8) & 0xff;
    data[index + 2] = target & 0xff;
  }
}

const parse = (colour: string): number => Number.parseInt(colour.slice(1), 16);

function createCanvas({ width, height }: Area): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
