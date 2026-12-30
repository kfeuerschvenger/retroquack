import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { OFFICE_SHEETS } from './sheets.ts';

/** Where a PNG file says how wide and how high it is. */
const WIDTH_OFFSET = 16;
const HEIGHT_OFFSET = 20;

/** The size of a picture of the office, read from its file, for the tests that say where things may stand. */
export function pictureSize(name: string): { width: number; height: number } {
  const file = readFileSync(resolve(import.meta.dirname, '../../public/assets/office', `${name}.png`));
  return { width: file.readUInt32BE(WIDTH_OFFSET), height: file.readUInt32BE(HEIGHT_OFFSET) };
}

/** The size of one picture of a sprite: a cell when its file is a sheet, else the whole file. */
export function frameSize(sprite: string): { width: number; height: number } {
  if (!Object.hasOwn(OFFICE_SHEETS, sprite)) {return pictureSize(sprite);}
  const { frameWidth, frameHeight } = OFFICE_SHEETS[sprite as keyof typeof OFFICE_SHEETS];
  return { width: frameWidth, height: frameHeight };
}
