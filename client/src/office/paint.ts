import { CATALOGUE, DIRECTIONS, paintedLayers, type Animation, type Direction, type Look, type Ramp } from '@retroquack/shared';
import { assetUrl } from '../assetUrl.ts';

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

const { frame: FRAME, columns: COLUMNS, animations: ANIMATIONS } = CATALOGUE;
const ROWS = Object.keys(ANIMATIONS).length * DIRECTIONS.length;
export const SHEET: Area = { x: 0, y: 0, width: COLUMNS * FRAME, height: ROWS * FRAME };

/** The animations that the office plays, in the order of the rows of its sheets. Sitting is for the rider of the chair. Running is never drawn there, so its rows are left out. */
export const OFFICE_ANIMATIONS = ['idle', 'walk', 'emote', 'sit'] as const satisfies readonly Animation[];
const OFFICE_ROWS = OFFICE_ANIMATIONS.length * DIRECTIONS.length;
/** The size of the sheet of a person in the office. */
export const OFFICE_SHEET: Area = { x: 0, y: 0, width: COLUMNS * FRAME, height: OFFICE_ROWS * FRAME };

/**
 * The files of the layers, as they were downloaded. A decoded sheet takes 2.9 MB, and a PNG of one takes about 17 KB, so the files are what stays: the whole catalogue is about 4 MB, which bounds the map, and each sheet is decoded when a layer needs it and released at once.
 */
const sheets = new Map<string, Promise<Blob>>();

/** A sheet that could not be had. `retryable` says whether trying again can help: a connection that dropped or a server that failed can recover, while a sheet that is not there or cannot be decoded never will. */
export class SheetError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = 'SheetError';
    this.retryable = retryable;
  }
}

/** Whether a failure to draw a character is worth trying again later. An error that is not a `SheetError` is a bug, which repeating does not fix. */
export const isRetryable = (error: unknown): boolean => error instanceof SheetError && error.retryable;

const HTTP_SERVER_ERROR = 500;
const HTTP_REQUEST_TIMEOUT = 408;
const HTTP_TOO_MANY_REQUESTS = 429;

/** Whether a refused download may work later: the server failed, or it asked for the request to be made again. */
function isTransientStatus(status: number): boolean {
  return status >= HTTP_SERVER_ERROR || status === HTTP_REQUEST_TIMEOUT || status === HTTP_TOO_MANY_REQUESTS;
}

/** Downloads a sheet once. A failed download is forgotten, so the next use tries again. */
function loadSheet(file: string): Promise<Blob> {
  const known = sheets.get(file);
  if (known) {return known;}
  const loading = fetch(assetUrl(`lpc/${file}`)).then(
    (answer) => {
      if (!answer.ok) {throw new SheetError(`The sheet ${file} did not download: ${answer.status}`, isTransientStatus(answer.status));}
      return answer.blob();
    },
    (error: unknown) => {
      throw new SheetError(`The sheet ${file} did not download: ${String(error)}`, true);
    },
  );
  sheets.set(file, loading);
  loading.catch(() => sheets.delete(file));
  return loading;
}

/** A sheet that is decoded, and that is released with `close` as soon as it is drawn. */
type Decoded = CanvasImageSource & { close: () => void };

/** Decodes a sheet off the main thread where the browser can, and with an image element where it cannot. */
async function decode(file: Blob): Promise<Decoded> {
  try {
    if (typeof createImageBitmap === 'function') {return await createImageBitmap(file);}
    const address = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = address;
      await image.decode();
      return Object.assign(image, { close: () => {} });
    } finally {
      URL.revokeObjectURL(address);
    }
  } catch (error) {
    throw new SheetError(`A sheet could not be decoded: ${String(error)}`, false);
  }
}

/** The time that the drawing of layers may take in one frame, which leaves room for the frame itself at 60 Hz. */
const FRAME_BUDGET_MS = 8;
let turns: Promise<void> = Promise.resolve();
let sliceStart = Number.NEGATIVE_INFINITY;

/** Waits for the next frame, or for a timer when the page is hidden and frames do not come. */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });

/**
 * Runs a piece of drawing after the ones before it, one at a time, and lets the page draw a frame once the pieces of this frame took their share of it. Many people drawing at once would otherwise run their pieces in the same frame and stop it.
 */
export function inTurn<T>(job: () => T | Promise<T>): Promise<T> {
  const done = turns.then(async () => {
    const result = await job();
    if (performance.now() - sliceStart >= FRAME_BUDGET_MS) {
      await nextFrame();
      sliceStart = performance.now();
    }
    return result;
  });
  turns = done.then(
    () => undefined,
    () => undefined,
  );
  return done;
}

/** The position of a frame in the sheet of the office, which holds only the animations of `OFFICE_ANIMATIONS`. */
export function officeFrameIndex(animation: (typeof OFFICE_ANIMATIONS)[number], direction: Direction, step: number): number {
  if (step >= ANIMATIONS[animation]) {throw new Error(`Unknown frame: ${animation} ${step}`);}
  return (OFFICE_ANIMATIONS.indexOf(animation) * DIRECTIONS.length + DIRECTIONS.indexOf(direction)) * COLUMNS + step;
}

/** The position of an animation frame in a sheet, counted from left to right and top to bottom. */
export function frameIndex(animation: Animation, direction: Direction, step: number): number {
  const block = Object.keys(ANIMATIONS).indexOf(animation);
  if (step >= ANIMATIONS[animation]) {throw new Error(`Unknown frame: ${animation} ${step}`);}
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
export function paintCharacter(look: Look, area: Area = SHEET): Promise<HTMLCanvasElement> {
  return compose(look, area, (pen, image) => pen.drawImage(image, -area.x, -area.y), area === SHEET);
}

type Place = (pen: CanvasRenderingContext2D, image: CanvasImageSource) => void;

/** Draws a character for the office: only the rows of `OFFICE_ANIMATIONS`, one after the other, which is 16 of the 20 rows of a whole sheet. Frames are found with `officeFrameIndex`. */
export function paintOfficeCharacter(look: Look): Promise<HTMLCanvasElement> {
  const place: Place = (pen, image) => {
    for (const [block, animation] of OFFICE_ANIMATIONS.entries()) {
      const source = animationArea(animation);
      pen.drawImage(image, source.x, source.y, source.width, source.height, 0, block * source.height, source.width, source.height);
    }
  };
  return compose(look, OFFICE_SHEET, place, true);
}

/** The context of a canvas that is kept in the memory of the page. A canvas of the graphics card would hold a second copy there, besides the texture that the office makes from this one. */
function memoryContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    throw new Error('The browser gave no 2D context for a canvas');
  }
  return context;
}

/** Runs the work for each item one after the other, each starting when the one before it is over. The first failure stops the rest. */
function inSequence<T>(items: readonly T[], work: (item: T, index: number) => unknown): Promise<void> {
  return items.reduce<Promise<void>>((before, item, index) => before.then(() => work(item, index)).then(() => undefined), Promise.resolve());
}

async function compose(look: Look, area: Area, place: Place, scheduled: boolean): Promise<HTMLCanvasElement> {
  const layers = paintedLayers(look);
  const files = await Promise.all(layers.map((layer) => loadSheet(layer.file)));
  const result = createCanvas(area);
  const scratch = createCanvas(area);
  const pen = memoryContext(scratch);
  const target = memoryContext(result);
  /** A piece of the work. When many people are drawn at once the pieces take turns, and each is small enough to fit in a frame. */
  const piece = <T>(job: () => T | Promise<T>): Promise<T> | T => (scheduled ? inTurn(job) : job());
  const stripHeight = Math.ceil(area.height / STRIPS);
  const stripTops = Array.from({ length: Math.ceil(area.height / stripHeight) || 0 }, (_, strip) => strip * stripHeight);
  await inSequence(layers, async ({ ramps }, index) => {
    await piece(async () => {
      // The decoding happens off the main thread, so the wait for it takes nothing from the frame. The sheet is released as soon as it is drawn.
      const waiting = performance.now();
      const sheet = await decode(files[index]);
      if (scheduled) {sliceStart += performance.now() - waiting;}
      try {
        pen.clearRect(0, 0, area.width, area.height);
        place(pen, sheet);
      } finally {
        sheet.close();
      }
    });
    // Reading the pixels back is the costly part, so it goes in strips.
    if (ramps.length > 0) {
      const apply = recolourer(ramps);
      await inSequence(stripTops, (top) =>
        piece(() => {
          const pixels = pen.getImageData(0, top, area.width, Math.min(stripHeight, area.height - top));
          apply(pixels.data);
          pen.putImageData(pixels, 0, top);
        }),
      );
    }
    await piece(() => target.drawImage(scratch, 0, 0));
  });
  return result;
}

/** How many strips the recolouring of a layer is split in. */
const STRIPS = 4;

/** Replaces the colours of each ramp. The source art has colours that are one unit off, so the neighbours count as well. */
export function recolour(data: Uint8ClampedArray, ramps: readonly Ramp[]): void {
  recolourer(ramps)(data);
}

/** Maps a colour and the 26 that are one unit off in a channel to the replacement, without overriding a colour that already has one. */
function addWithNeighbours(replacements: Map<number, number>, source: number, target: number): void {
  for (const offset of NEIGHBOUR_OFFSETS) {
    const key = source + offset;
    if (!replacements.has(key)) {replacements.set(key, target);}
  }
}

/** The packed-colour offsets of a colour and its 26 neighbours, in red, green, blue order. */
const NEIGHBOUR_OFFSETS: readonly number[] = [-1, 0, 1].flatMap((red) => [-1, 0, 1].flatMap((green) => [-1, 0, 1].map((blue) => red * 0x10000 + green * 0x100 + blue)));

/** Where the opacity sits among the four bytes of a pixel. */
const ALPHA_OFFSET = 3;

/** The same as `recolour`, with the table of replacements built once, for work that goes on in several pieces. */
export function recolourer(ramps: readonly Ramp[]): (data: Uint8ClampedArray) => void {
  const replacements = new Map<number, number>();
  for (const { from, to } of ramps) {
    for (const [index, colour] of from.entries()) {
      addWithNeighbours(replacements, parse(colour), parse(to[index]));
    }
  }
  return (data) => {
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + ALPHA_OFFSET] === 0) {continue;}
      const target = replacements.get(data[index] * 0x10000 + data[index + 1] * 0x100 + data[index + 2]);
      if (target !== undefined) {
        data[index] = target >> 16;
        data[index + 1] = (target >> 8) & 0xff;
        data[index + 2] = target & 0xff;
      }
    }
  };
}

const parse = (colour: string): number => Number.parseInt(colour.slice(1), 16);

function createCanvas({ width, height }: Area): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
