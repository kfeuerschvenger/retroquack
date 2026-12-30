import { OBSTACLES, PLACES, PROPS, RUG, TILE, VOTE_OPTIONS_MAX, VOTE_OPTIONS_MIN, voteZones, WALL_HEIGHT, WORLD } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { declarationOf, OBJECT_IDS } from '../objects/registry.ts';
import { COMMON_FRAMES, floorFrame, PIECE, SPECIAL_PIECES } from './floor.ts';
import { frameSize, pictureSize } from './pictureSize.ts';
import { OFFICE_SHEETS } from './sheets.ts';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** What a picture that stands at a point covers, whose `y` is its lower edge. */
function standing(sprite: string, { x, y }: { x: number; y: number }): Box {
  const { width, height } = frameSize(sprite);
  return { x: x - width / 2, y: y - height, width, height };
}

const tileOf = ({ column, row }: { column: number; row: number }): Box => ({ x: column * TILE, y: row * TILE, width: TILE, height: TILE });

const rug = pictureSize('rug');
const COVERS: readonly Box[] = [
  { x: RUG.x - rug.width / 2, y: RUG.y - rug.height / 2, ...rug },
  ...PROPS.map((prop) => standing(prop.sprite, prop)),
  ...OBJECT_IDS.map((id) => standing(declarationOf(id).sprites.closed, PLACES[id].at)),
  ...OBSTACLES,
];
/** The frames of a few places. Everybody sees the same floor, so another choice of tiles has to be a decision and not a side effect. */
const EXPECTED = [3, 5, 5, 0, 2];
const VOTE_COUNTS = Array.from({ length: VOTE_OPTIONS_MAX - VOTE_OPTIONS_MIN + 1 }, (_, index) => VOTE_OPTIONS_MIN + index);

const places = Array.from({ length: (WORLD.width / TILE) * (WORLD.height / TILE) }, (_, index) => ({ column: index % (WORLD.width / TILE), row: Math.floor(index / (WORLD.width / TILE)) }));

describe('the frame of a place of the floor', () => {
  it('is the same every time', () => {
    const frames = () => places.map(({ column, row }) => floorFrame(column, row));
    expect(frames()).toEqual(frames());
    expect([floorFrame(0, 3), floorFrame(1, 3), floorFrame(2, 3), floorFrame(0, 4), floorFrame(5, 9)]).toEqual(EXPECTED);
  });

  it('is one of the common planks outside the special places, and every one of them shows', () => {
    const special = new Set(SPECIAL_PIECES.map(({ column, row }) => `${column},${row}`));
    const common = places.filter(({ column, row }) => !special.has(`${column},${row}`)).map(({ column, row }) => floorFrame(column, row));
    expect(new Set(common)).toEqual(new Set(Array.from({ length: COMMON_FRAMES }, (_, frame) => frame)));
  });

  it('is the special piece at its place, and the sheet holds every frame', () => {
    const frames = pictureSize('floor-tiles').width / OFFICE_SHEETS['floor-tiles'].frameWidth;
    for (const { column, row, frame } of SPECIAL_PIECES) {
      expect(floorFrame(column, row)).toBe(frame);
      expect(frame).toBeGreaterThanOrEqual(COMMON_FRAMES);
      expect(frame).toBeLessThan(frames);
    }
    expect(new Set(SPECIAL_PIECES.map((piece) => piece.frame)).size).toBe(frames - COMMON_FRAMES);
  });
});

describe('the special pieces of the floor', () => {
  it('keep each darker board unbroken, from its start to its end', () => {
    const starts = SPECIAL_PIECES.filter((piece) => piece.frame === PIECE.darkStart);
    const lengths = starts.map(({ column, row }) => {
      let length = 1;
      while (floorFrame(column + length, row) === PIECE.darkMiddle) {length += 1;}
      expect(floorFrame(column + length, row)).toBe(PIECE.darkEnd);
      return length + 1;
    });
    expect(lengths).toEqual([3, 2]);
    const parts = SPECIAL_PIECES.filter((piece) => piece.frame >= PIECE.darkStart);
    expect(parts).toHaveLength(lengths.reduce((sum, length) => sum + length, 0));
  });

  it.each(SPECIAL_PIECES)('lie inside the floor at column $column, row $row', (piece) => {
    const { x, y, width, height } = tileOf(piece);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(WORLD.width);
    expect(y).toBeGreaterThanOrEqual(WALL_HEIGHT);
    expect(y + height).toBeLessThanOrEqual(WORLD.height);
  });

  it.each(VOTE_COUNTS)('stay out of the zones of a vote with %i options', (count) => {
    const covered = SPECIAL_PIECES.filter((piece) => voteZones(count).some((zone) => overlaps(tileOf(piece), zone)));
    expect(covered).toEqual([]);
  });

  it('are not hidden under furniture or the rug', () => {
    const covered = SPECIAL_PIECES.filter((piece) => COVERS.some((cover) => overlaps(tileOf(piece), cover)));
    expect(covered).toEqual([]);
  });
});
