import { randomBytes } from 'node:crypto';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';

/** The channels of a pixel without and with transparency. */
const RGB_CHANNELS = 3;
const RGBA_CHANNELS = 4;
const OPAQUE = 255;
/** How long each frame of a test GIF stays, in hundredths of a second. */
const GIF_FRAME_DELAY = 40;
/** Where the header of a PNG puts its width and its height, after the signature and the length and name of the first chunk. The check value covers the name of the chunk and its data, and is written right after them. */
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const PNG_HEADER_START = 12;
const PNG_HEADER_END = 29;
/** The screen descriptor of a GIF takes this many bytes after its signature. */
const GIF_SCREEN_BYTES = 7;
/** A table of two colours, black and white, and the byte that ends the file. */
const GIF_TWO_COLOURS = Buffer.from('000000ffffff', 'hex');
const GIF_TRAILER = Buffer.from('3b', 'hex');

/** Test images, drawn here so that no test downloads anything or keeps a binary file. */

/** A PNG of one flat colour. */
export function png(width: number, height: number, colour = '#cc3366'): Promise<Buffer> {
  return sharp({ create: { width, height, channels: RGB_CHANNELS, background: colour } }).png().toBuffer();
}

/** A PNG of noise, which nothing compresses: 1920 by 1080 weighs about 6 MB, like a screenshot or a wallpaper that somebody picks from a folder. */
export function noisePng(width: number, height: number): Promise<Buffer> {
  return sharp(randomBytes(width * height * RGB_CHANNELS), { raw: { width, height, channels: RGB_CHANNELS } }).png({ compressionLevel: 1 }).toBuffer();
}

/** A JPEG with an EXIF block that says who took it and where, and that its camera was held on its side. */
export function jpegWithExif(width = 200, height = 100): Promise<Buffer> {
  return sharp({ create: { width, height, channels: RGB_CHANNELS, background: '#3366cc' } })
    .jpeg()
    .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'Somebody Private', Software: 'Secret Camera' } } })
    .toBuffer();
}

/** An animated GIF of noise, which is what makes a conversion take real time: every frame is different and nothing compresses. */
export async function animatedGif(width: number, height: number, frames: number, block = 1): Promise<Buffer> {
  const smallWidth = Math.ceil(width / block);
  const smallHeight = Math.ceil(height / block);
  const frame = (): Promise<Buffer> => {
    const pixels = randomBytes(smallWidth * smallHeight * RGBA_CHANNELS);
    // Opaque, so that the frames are what they look like.
    for (let at = RGBA_CHANNELS - 1; at < pixels.length; at += RGBA_CHANNELS) {pixels[at] = OPAQUE;}
    // With a block larger than one pixel the noise is coarse, which is what makes a GIF small enough to upload and still different in every frame.
    return sharp(pixels, { raw: { width: smallWidth, height: smallHeight, channels: RGBA_CHANNELS } }).resize(width, height, { kernel: 'nearest', fit: 'fill' }).png({ compressionLevel: 0 }).toBuffer();
  };
  const pictures = await Promise.all(Array.from({ length: frames }, frame));
  return sharp(pictures, { join: { animated: true } })
    .gif({ delay: Array.from({ length: frames }, () => GIF_FRAME_DELAY), loop: 0, effort: 1, colours: 64 })
    .toBuffer();
}

/** A small PNG whose header was changed to claim a huge size, with the check value of the header made again so that it still looks valid. */
export async function pixelBombPng(side = 30_000): Promise<Buffer> {
  const real = await png(8, 8);
  const bomb = Buffer.from(real);
  // The signature takes 8 bytes, the length and the name of the first chunk 8 more, and then the header: width, height and the rest.
  bomb.writeUInt32BE(side, PNG_WIDTH_OFFSET);
  bomb.writeUInt32BE(side, PNG_HEIGHT_OFFSET);
  bomb.writeUInt32BE(crc32(bomb.subarray(PNG_HEADER_START, PNG_HEADER_END)), PNG_HEADER_END);
  return bomb;
}

/** A GIF whose header says it is far larger than any limit, in a few dozen bytes. Nothing in it is decodable, which is the point: it must be refused before anybody tries. */
export function pixelBombGif(side = 60_000): Buffer {
  const header = Buffer.from('GIF89a', 'ascii');
  const screen = Buffer.alloc(GIF_SCREEN_BYTES);
  screen.writeUInt16LE(side, 0);
  screen.writeUInt16LE(side, 2);
  // A global table of two colours, then the end of the file.
  screen[4] = 0x80;
  return Buffer.concat([header, screen, GIF_TWO_COLOURS, GIF_TRAILER]);
}
