export type ImageKind = 'gif' | 'png' | 'jpeg' | 'webp';

const ascii = (data: Uint8Array, start: number, text: string): boolean => text.length + start <= data.length && [...text].every((character, index) => data[start + index] === character.charCodeAt(0));

/**
 * What an image is, from its first bytes and never from its name or its declared type, or null for anything else. SVG, TIFF, HEIF and the rest are not accepted: the formats are few on purpose, so that the decoders that run on strangers' files are few.
 */
export function sniff(data: Uint8Array): ImageKind | null {
  if (ascii(data, 0, 'GIF87a') || ascii(data, 0, 'GIF89a')) return 'gif';
  if (data.length > 8 && data[0] === 0x89 && ascii(data, 1, 'PNG') && data[4] === 0x0d && data[5] === 0x0a && data[6] === 0x1a && data[7] === 0x0a) return 'png';
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpeg';
  if (ascii(data, 0, 'RIFF') && ascii(data, 8, 'WEBP')) return 'webp';
  return null;
}
