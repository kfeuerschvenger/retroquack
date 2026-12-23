import { PLACES } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { declarationOf, OBJECT_IDS } from '../objects/registry.ts';
import { nearestInReach, REACH } from './reach.ts';
import { strikeSequence } from './strike.ts';

const objects = OBJECT_IDS.map((id) => ({ id, spot: PLACES[id].spot }));
const offered = (x: number, y: number) => nearestInReach(objects, { x, y })?.id;

describe('the object that is offered', () => {
  it('is the nearest one when two are within reach', () => {
    expect(offered(530, 146)).toBe('gong');
    expect(offered(570, 146)).toBe('cabinet');
  });

  it('is the board wherever it is within reach left of its middle', () => {
    const { spot } = PLACES.board;
    for (let x = spot.x - REACH; x <= spot.x; x += 1) {
      for (let y = 106; y <= spot.y + REACH; y += 2) {
        if (Math.hypot(x - spot.x, y - spot.y) < REACH) {expect(offered(x, y), `at ${x},${y}`).toBe('board');}
      }
    }
  });

  it('is the red button at its place, where no other object is ever in reach with it', () => {
    const { spot } = PLACES.redButton;
    expect(offered(spot.x, spot.y)).toBe('redButton');
    for (const other of objects.filter(({ id }) => id !== 'redButton')) {
      expect(Math.hypot(other.spot.x - spot.x, other.spot.y - spot.y), other.id).toBeGreaterThanOrEqual(REACH * 2);
    }
  });

  it('is none out of reach', () => {
    expect(offered(PLACES.gong.spot.x, PLACES.gong.spot.y + REACH)).toBeUndefined();
  });
});

describe('the pictures of a strike', () => {
  const { sprites } = declarationOf('gong');

  it('swing and end with the still gong', () => {
    const sequence = strikeSequence(sprites, false);
    expect(sequence.slice(0, 2)).toEqual(sprites.strike);
    expect(sequence.at(-1)).toBe(sprites.closed);
  });

  it('are none with reduced motion, or for an object that is not struck', () => {
    expect(strikeSequence(sprites, true)).toEqual([]);
    expect(strikeSequence(declarationOf('board').sprites, false)).toEqual([]);
  });
});
