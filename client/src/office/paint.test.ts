import { DEFAULT_LOOK, DIRECTIONS, paintedLayers, type Animation } from '@retroquack/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The drawing context of a canvas, with the calls that it received. */
function context() {
  return {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) })),
    putImageData: vi.fn(),
  };
}

let contexts: ReturnType<typeof context>[];
let bitmaps: { close: ReturnType<typeof vi.fn> }[];
let fetched: string[];
const answer = (status = 200) => ({ ok: status >= 200 && status < 300, status, blob: async () => new Blob(['png']) });

beforeEach(() => {
  contexts = [];
  bitmaps = [];
  fetched = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    const made = context();
    contexts.push(made);
    return made;
  }) as never);
  vi.stubGlobal('fetch', vi.fn(async (address: string) => (fetched.push(address), answer())));
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => {
      const bitmap = { close: vi.fn() };
      bitmaps.push(bitmap);
      return bitmap;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A fresh copy of the module, because it keeps the files that it downloaded. */
async function load() {
  vi.resetModules();
  return import('./paint.ts');
}

const layers = paintedLayers(DEFAULT_LOOK);
const recoloured = layers.filter((layer) => layer.ramps.length > 0).length;
const files = new Set(layers.map((layer) => layer.file));

describe('painting a character for the office', () => {
  it('copies every frame that the office plays from its place in the whole sheet to the place of its number', async () => {
    const { paintOfficeCharacter, frameArea } = await load();
    const { officeFrames, officeFrameArea } = await import('./officeSheet.ts');
    await paintOfficeCharacter(DEFAULT_LOOK);
    const [scratch] = contexts;
    const copies = scratch.drawImage.mock.calls.slice(0, officeFrames(false).length).map(([, ...areas]) => areas);
    expect(copies).toEqual(
      officeFrames(false).map((frame, index) => {
        // A character without wings plays no flap, so each of its animations is one of the whole sheet.
        // The first layer is the body, which stays where it faced while the head glances.
        const from = frameArea(frame.animation as Animation, frame.body ?? frame.direction, frame.step);
        const to = officeFrameArea(index);
        return [from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height];
      }),
    );
  });

  it('takes what is worn on the head from where the head turns in a glance, and the rest from where the body faces', async () => {
    const { paintOfficeCharacter, frameArea } = await load();
    const { officeFrames, officeGlanceIndex } = await import('./officeSheet.ts');
    await paintOfficeCharacter(DEFAULT_LOOK);
    const [scratch] = contexts;
    const glance = officeGlanceIndex('down', 'left');
    const rows = layers.map((_layer, index) => scratch.drawImage.mock.calls[index * officeFrames(false).length + glance]?.[2]);
    expect(layers.some((layer) => layer.head)).toBe(true);
    expect(rows).toEqual(layers.map((layer) => frameArea('idle', layer.head ? 'left' : 'down', 0).y));
  });

  it('downloads each sheet once, draws every layer, recolours it in strips and releases each sheet', async () => {
    const { paintOfficeCharacter } = await load();
    const { officeFrames, officeSheetArea } = await import('./officeSheet.ts');
    const sheet = officeSheetArea(false);
    const canvas = await paintOfficeCharacter(DEFAULT_LOOK);
    expect(canvas.width).toBe(sheet.width);
    expect(canvas.height).toBe(sheet.height);
    expect(fetched).toHaveLength(files.size);
    expect(fetched.every((address) => /\/assets\/lpc\/.+\?v=/.test(address))).toBe(true);
    expect(bitmaps).toHaveLength(layers.length);
    for (const bitmap of bitmaps) {expect(bitmap.close).toHaveBeenCalledOnce();}
    // The scratch canvas asks for its context first, and the canvas of the result second.
    const [scratch, result] = contexts;
    expect(result.drawImage).toHaveBeenCalledTimes(layers.length);
    expect(scratch.getImageData).toHaveBeenCalledTimes(recoloured * 4);
    expect(scratch.putImageData).toHaveBeenCalledTimes(recoloured * 4);
    // The strips cover the whole sheet, once.
    const rows = scratch.getImageData.mock.calls.slice(0, 4).map(([, top, , height]) => [top, height]);
    expect(rows.reduce((sum, [, height]) => sum + height, 0)).toBe(sheet.height);
    expect(rows.map(([top]) => top)).toEqual([0, 192, 384, 576]);
    // Each layer is placed frame by frame.
    expect(scratch.drawImage).toHaveBeenCalledTimes(layers.length * officeFrames(false).length);
  });

  it('flaps only the wings, over a character who holds the first idle frame', async () => {
    const { paintOfficeCharacter, frameArea, SHEET } = await load();
    const { officeFrames, officeSheetArea } = await import('./officeSheet.ts');
    const look = { ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, extra: { piece: 'wings', dye: 'light' } } };
    const winged = paintedLayers(look);
    const canvas = await paintOfficeCharacter(look);
    expect(canvas.height).toBe(officeSheetArea(true).height);
    const frames = officeFrames(true);
    const [scratch] = contexts;
    /** Where the frames of a flap that faces a way were taken from in the sheet of a layer. */
    const flapSources = (layer: number, direction: string) =>
      frames.flatMap((frame, index) => {
        if (frame.animation !== 'flap' || frame.direction !== direction) {return [];}
        const [, x, y] = scratch.drawImage.mock.calls[layer * frames.length + index];
        return [[x, y]];
      });
    for (const [layer, { flap }] of winged.entries()) {
      for (const [row, direction] of DIRECTIONS.entries()) {
        const still = frameArea('idle', direction, 0);
        const expected = [0, 1, 2, 3].map((pose) => (flap ? [pose * 64, SHEET.height + row * 64] : [still.x, still.y]));
        expect(flapSources(layer, direction)).toEqual(expected);
      }
    }
    expect(winged.filter(({ flap }) => flap)).toHaveLength(2);
  });

  it('keeps the files that it downloaded for the next person', async () => {
    const { paintOfficeCharacter } = await load();
    await paintOfficeCharacter(DEFAULT_LOOK);
    await paintOfficeCharacter(DEFAULT_LOOK);
    expect(fetched).toHaveLength(files.size);
    expect(bitmaps).toHaveLength(layers.length * 2);
  });

  it('releases a sheet even when drawing it fails', async () => {
    const { paintOfficeCharacter } = await load();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ ...context(), clearRect: () => { throw new Error('canvas lost'); } })) as never);
    await expect(paintOfficeCharacter(DEFAULT_LOOK)).rejects.toThrow('canvas lost');
    expect(bitmaps[0].close).toHaveBeenCalledOnce();
  });

  it('draws the area of a sheet for the wardrobe without taking turns', async () => {
    const { paintCharacter } = await load();
    const area = { x: 0, y: 128, width: 576, height: 256 };
    const canvas = await paintCharacter(DEFAULT_LOOK, area);
    expect([canvas.width, canvas.height]).toEqual([576, 256]);
    expect(contexts[0].drawImage).toHaveBeenCalledWith(expect.anything(), -0, -128);
  });
});

describe('a sheet that cannot be had', () => {
  it('is a failure that is worth another try when the connection drops, and is forgotten so that the next try downloads again', async () => {
    const { paintOfficeCharacter, isRetryable } = await load();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const error = await paintOfficeCharacter(DEFAULT_LOOK).catch((reason: unknown) => reason);
    expect(isRetryable(error)).toBe(true);
    vi.stubGlobal('fetch', vi.fn(async (address: string) => (fetched.push(address), answer())));
    await paintOfficeCharacter(DEFAULT_LOOK);
    expect(fetched).toHaveLength(files.size);
  });

  it('is retried for a server that failed and not for a sheet that is not there', async () => {
    const { paintOfficeCharacter, isRetryable } = await load();
    vi.stubGlobal('fetch', vi.fn(async () => answer(503)));
    expect(isRetryable(await paintOfficeCharacter(DEFAULT_LOOK).catch((reason: unknown) => reason))).toBe(true);
    vi.stubGlobal('fetch', vi.fn(async () => answer(404)));
    expect(isRetryable(await paintOfficeCharacter(DEFAULT_LOOK).catch((reason: unknown) => reason))).toBe(false);
  });

  it('is not retried when it cannot be decoded, and a bug is not either', async () => {
    const { paintOfficeCharacter, isRetryable } = await load();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new DOMException('The source image could not be decoded', 'InvalidStateError'); }));
    expect(isRetryable(await paintOfficeCharacter(DEFAULT_LOOK).catch((reason: unknown) => reason))).toBe(false);
    expect(isRetryable(new TypeError('x is not a function'))).toBe(false);
  });
});

describe('a browser without createImageBitmap', () => {
  it('decodes each sheet with an image from an address that it releases', async () => {
    const { paintOfficeCharacter } = await load();
    vi.stubGlobal('createImageBitmap', undefined);
    const decoded: { src: string; decode: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = vi.fn(async () => {});
        constructor() {
          decoded.push(this);
        }
      },
    );
    const created: string[] = [];
    const revoked: string[] = [];
    URL.createObjectURL = () => {
      const address = `blob:test/${created.length}`;
      created.push(address);
      return address;
    };
    URL.revokeObjectURL = (address) => void revoked.push(address);
    const canvas = await paintOfficeCharacter(DEFAULT_LOOK);
    expect(canvas).toBeTruthy();
    expect(decoded).toHaveLength(layers.length);
    expect(decoded[0].decode).toHaveBeenCalledOnce();
    expect(decoded.map((image) => image.src)).toEqual(created);
    expect(revoked).toEqual(created);
    expect(bitmaps).toHaveLength(0);
  });

  it('fails without a retry when the image cannot be decoded', async () => {
    const { paintOfficeCharacter, isRetryable } = await load();
    vi.stubGlobal('createImageBitmap', undefined);
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = async () => {
          throw new Error('broken');
        };
      },
    );
    URL.createObjectURL = () => 'blob:test/1';
    URL.revokeObjectURL = () => {};
    expect(isRetryable(await paintOfficeCharacter(DEFAULT_LOOK).catch((reason: unknown) => reason))).toBe(false);
  });
});
