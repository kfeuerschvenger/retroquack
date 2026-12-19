import { createHash } from 'node:crypto';
import sharp, { type Sharp } from 'sharp';
import { ImageFailure } from './failure.ts';
import { LIMITS } from './limits.ts';
import { sniff, type ImageKind } from './sniff.ts';

/** The result of a conversion: the WebP file, the hash that names it, and what it looks like. */
export interface Converted {
  data: Buffer;
  hash: string;
  animated: boolean;
  width: number;
  height: number;
}

/** WebP cannot hold a side longer than this, and nothing that arrives here is near it after the reduction. */
const WEBP_MAX_SIDE = 16_383;
/** The qualities that are tried, from the first to the last resort. */
const QUALITIES = [80, 55] as const;

/** The libuv threads and the cache of libvips are shared by the whole process, so they are kept small and without a cache: nothing here is converted twice. */
let configured = false;
function configure(): void {
  if (configured) return;
  configured = true;
  sharp.cache(false);
  sharp.concurrency(1);
}

function open(data: Uint8Array, animated: boolean, pixels: number): Sharp {
  // `failOn: 'error'` stops at a damaged file instead of drawing what it could, and the pixel limit makes the decoder itself refuse a bomb that the checks below missed.
  return sharp(data, { animated, limitInputPixels: pixels, failOn: 'error', sequentialRead: true });
}

/**
 * Turns an image into WebP, animated when the original is, with its longest side at most `LIMITS.maxSide` and without any metadata. The original is not kept: nothing here writes it anywhere. It runs in a worker, because a long GIF takes seconds of processor.
 *
 * The file is named by the SHA-256 of what this returns, and not of what came in. That way the name is the hash of the file that is served, it can be checked against the file, and the name tells nothing about the original. The price is that two different files that look the same are stored twice, and that is rare and costs little.
 */
export async function convertImage(input: Uint8Array): Promise<Converted> {
  configure();
  const kind: ImageKind | null = sniff(input);
  if (!kind) throw new ImageFailure('unsupported', 'not a GIF, PNG, JPEG or WebP');
  const animatable = kind === 'gif' || kind === 'webp';
  // A GIF says how large its screen is in its first bytes, and no frame is larger than it. A file that claims a huge one is refused before the decoder sees it, whatever else is wrong with it.
  if (kind === 'gif' && input.length >= 10) {
    const header = new DataView(input.buffer, input.byteOffset, input.byteLength);
    if (header.getUint16(6, true) * header.getUint16(8, true) > LIMITS.maxAnimatedPixels) throw new ImageFailure('tooLarge', 'the screen of the GIF is too large');
  }
  try {
    const meta = await open(input, animatable, LIMITS.maxAnimatedPixels).metadata();
    if (meta.format !== kind) throw new ImageFailure('unsupported', 'the content does not match its format');
    const frames = meta.pages ?? 1;
    const width = meta.width ?? 0;
    const frameHeight = meta.pageHeight ?? meta.height ?? 0;
    if (width < 1 || frameHeight < 1 || width > WEBP_MAX_SIDE * 4 || frameHeight > WEBP_MAX_SIDE * 4) throw new ImageFailure('corrupt', 'no size');
    if (frames > LIMITS.maxFrames) throw new ImageFailure('tooManyFrames', `${frames} frames`);
    const animated = animatable && frames > 1;
    const pixels = width * frameHeight * (animated ? frames : 1);
    if (pixels > (animated ? LIMITS.maxAnimatedPixels : LIMITS.maxStillPixels)) throw new ImageFailure('tooLarge', `${pixels} pixels`);

    for (const quality of QUALITIES) {
      let pipeline = open(input, animated, animated ? LIMITS.maxAnimatedPixels : LIMITS.maxStillPixels);
      // Turn the picture the way its camera said, which is what the person saw. The orientation is metadata, and it goes with the rest.
      if (!animated) pipeline = pipeline.rotate();
      const { data, info } = await pipeline
        .resize({ width: LIMITS.maxSide, height: LIMITS.maxSide, fit: 'inside', withoutEnlargement: true })
        // A GIF is a few colours and hard edges, so a still is encoded for a photo and an animation is encoded fast: the effort of an animation grows with its frames.
        .webp({ quality, effort: animated ? 2 : 4, smartSubsample: !animated })
        .toBuffer({ resolveWithObject: true });
      if (data.length <= LIMITS.maxOutputBytes) {
        const outFrames = info.pages ?? 1;
        return {
          data,
          hash: createHash('sha256').update(data).digest('hex'),
          animated: animated && outFrames > 1,
          width: info.width,
          height: outFrames > 1 ? Math.round(info.height / outFrames) : info.height,
        };
      }
    }
    throw new ImageFailure('tooLarge', 'the converted file is too big');
  } catch (error) {
    throw error instanceof ImageFailure ? error : new ImageFailure(/pixel limit|exceeds pixel/i.test(String(error)) ? 'tooLarge' : 'corrupt', error instanceof Error ? error.message : undefined);
  }
}
