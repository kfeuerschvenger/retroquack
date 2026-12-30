import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Where a PNG file says how wide and how high it is. */
const WIDTH_OFFSET = 16;
const HEIGHT_OFFSET = 20;

/** The size of a picture of the office, read from its file, for the tests that say where things may stand. */
export function pictureSize(name: string): { width: number; height: number } {
  const file = readFileSync(resolve(import.meta.dirname, '../../public/assets/office', `${name}.png`));
  return { width: file.readUInt32BE(WIDTH_OFFSET), height: file.readUInt32BE(HEIGHT_OFFSET) };
}
