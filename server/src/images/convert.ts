import { createHash } from 'node:crypto';
import sharp, { type Metadata, type OutputInfo, type Sharp } from 'sharp';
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
const PRIMARY_QUALITY = 80;
const FALLBACK_QUALITY = 55;
const QUALITIES = [PRIMARY_QUALITY, FALLBACK_QUALITY] as const;
/** Where the header of a GIF holds the size of its screen: width and height as little-endian 16-bit numbers, and the header is at least this long. */
const GIF_SCREEN_WIDTH_OFFSET = 6;
const GIF_SCREEN_HEIGHT_OFFSET = 8;
const GIF_HEADER_BYTES = 10;

/** The libuv threads and the cache of libvips are shared by the whole process, so they are kept small and without a cache: nothing here is converted twice. */
let configured = false;
function configure(): void {
  if (configured) {return;}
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
  if (!kind) {throw new ImageFailure('unsupported', 'not a GIF, PNG, JPEG or WebP');}
  const animatable = kind === 'gif' || kind === 'webp';
  refuseHugeGifScreen(kind, input);
  try {
    const meta = await open(input, animatable, LIMITS.maxAnimatedPixels).metadata();
    const animated = checkMetadata(meta, kind, animatable);
    return await encode(input, animated);
  } catch (error) {
    throw toFailure(error);
  }
}

/** A GIF says how large its screen is in its first bytes, and no frame is larger than it. A file that claims a huge one is refused before the decoder sees it, whatever else is wrong with it. */
function refuseHugeGifScreen(kind: ImageKind, input: Uint8Array): void {
  if (kind !== 'gif' || input.length < GIF_HEADER_BYTES) {return;}
  const header = new DataView(input.buffer, input.byteOffset, input.byteLength);
  if (header.getUint16(GIF_SCREEN_WIDTH_OFFSET, true) * header.getUint16(GIF_SCREEN_HEIGHT_OFFSET, true) > LIMITS.maxAnimatedPixels) {throw new ImageFailure('tooLarge', 'the screen of the GIF is too large');}
}

const pixelLimit = (animated: boolean): number => (animated ? LIMITS.maxAnimatedPixels : LIMITS.maxStillPixels);

/** The size of one frame, with 0 for whatever the decoder did not report. */
function frameSize(meta: Metadata): { width: number; frameHeight: number } {
  return { width: meta.width ?? 0, frameHeight: meta.pageHeight ?? meta.height ?? 0 };
}

/** Whether a side is something that WebP can hold after the reduction. */
function sideInRange(side: number): boolean {
  return !(side < 1 || side > WEBP_MAX_SIDE * 4);
}

/** Refuses what the decoder reports when it does not fit the format sniffed or the limits, and says whether the file is to be converted as an animation. */
function checkMetadata(meta: Metadata, kind: ImageKind, animatable: boolean): boolean {
  if (meta.format !== kind) {throw new ImageFailure('unsupported', 'the content does not match its format');}
  const frames = meta.pages ?? 1;
  const { width, frameHeight } = frameSize(meta);
  if (!sideInRange(width) || !sideInRange(frameHeight)) {throw new ImageFailure('corrupt', 'no size');}
  if (frames > LIMITS.maxFrames) {throw new ImageFailure('tooManyFrames', `${frames} frames`);}
  const animated = animatable && frames > 1;
  const pixels = width * frameHeight * (animated ? frames : 1);
  if (pixels > pixelLimit(animated)) {throw new ImageFailure('tooLarge', `${pixels} pixels`);}
  return animated;
}

/** One encoding pass at `quality`. */
async function encodeOnce(input: Uint8Array, animated: boolean, quality: number): Promise<{ data: Buffer; info: OutputInfo }> {
  let pipeline = open(input, animated, pixelLimit(animated));
  // Turn the picture the way its camera said, which is what the person saw. The orientation is metadata, and it goes with the rest.
  if (!animated) {pipeline = pipeline.rotate();}
  return pipeline
    .resize({ width: LIMITS.maxSide, height: LIMITS.maxSide, fit: 'inside', withoutEnlargement: true })
    // A GIF is a few colours and hard edges, so a still is encoded for a photo and an animation is encoded fast: the effort of an animation grows with its frames.
    .webp({ quality, effort: animated ? 2 : 4, smartSubsample: !animated })
    .toBuffer({ resolveWithObject: true });
}

/** The result of a pass that fits the output limit. */
function describeOutput(data: Buffer, info: OutputInfo, animated: boolean): Converted {
  const outFrames = info.pages ?? 1;
  return {
    data,
    hash: createHash('sha256').update(data).digest('hex'),
    animated: animated && outFrames > 1,
    width: info.width,
    height: outFrames > 1 ? Math.round(info.height / outFrames) : info.height,
  };
}

/** Encodes at each quality in turn and keeps the first result that fits the output limit. */
async function encode(input: Uint8Array, animated: boolean): Promise<Converted> {
  for (const quality of QUALITIES) {
    const { data, info } = await encodeOnce(input, animated, quality);
    if (data.length <= LIMITS.maxOutputBytes) {return describeOutput(data, info, animated);}
  }
  throw new ImageFailure('tooLarge', 'the converted file is too big');
}

/** What a failure of the conversion is reported as: an `ImageFailure` is kept, a decoder that hit the pixel limit is too large, and anything else is a corrupt file. */
function toFailure(error: unknown): ImageFailure {
  if (error instanceof ImageFailure) {return error;}
  const code = /pixel limit|exceeds pixel/i.test(String(error)) ? 'tooLarge' : 'corrupt';
  return new ImageFailure(code, error instanceof Error ? error.message : undefined);
}
