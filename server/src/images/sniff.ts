export type ImageKind = 'gif' | 'png' | 'jpeg' | 'webp';

const bytesAt = (data: Uint8Array, start: number, expected: Uint8Array): boolean => start + expected.length <= data.length && expected.every((byte, index) => data[start + index] === byte);

const ascii = (data: Uint8Array, start: number, text: string): boolean => bytesAt(data, start, Buffer.from(text, 'latin1'));

/** The signature of a PNG: a byte that is not text, `PNG`, and the line-ending bytes that catch a file that went through a text-mode transfer. */
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG_HEAD = Buffer.from('ffd8ff', 'hex');

const isGif = (data: Uint8Array): boolean => ascii(data, 0, 'GIF87a') || ascii(data, 0, 'GIF89a');
const isPng = (data: Uint8Array): boolean => data.length > PNG_SIGNATURE.length && bytesAt(data, 0, PNG_SIGNATURE);
const isJpeg = (data: Uint8Array): boolean => data.length > JPEG_HEAD.length && bytesAt(data, 0, JPEG_HEAD);
const isWebp = (data: Uint8Array): boolean => ascii(data, 0, 'RIFF') && ascii(data, 8, 'WEBP');

/** The formats in the order they are tried. */
const DETECTORS: readonly (readonly [ImageKind, (data: Uint8Array) => boolean])[] = [
  ['gif', isGif],
  ['png', isPng],
  ['jpeg', isJpeg],
  ['webp', isWebp],
];

/**
 * What an image is, from its first bytes and never from its name or its declared type, or null for anything else. SVG, TIFF, HEIF and the rest are not accepted: the formats are few on purpose, so that the decoders that run on strangers' files are few.
 */
export function sniff(data: Uint8Array): ImageKind | null {
  for (const [kind, matches] of DETECTORS) {
    if (matches(data)) {return kind;}
  }
  return null;
}
