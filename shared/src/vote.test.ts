import { describe, expect, it } from 'vitest';
import { FLOOR_BOUNDS, OBSTACLES, WORLD } from './layout.ts';
import { clientMessages } from './protocol.ts';
import { PHASES } from './retro.ts';
import { countZones, readVote, voteStartSchema, votingAllowed, voteZones, zoneAt, zoneSpot, type VoteView } from './vote.ts';

const note = (n: number) => n.toString(16).padStart(24, '0');
const start = { question: '¿Seguimos?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [] };

describe('when a vote may be held', () => {
  it('is allowed where the notes are turned over, and in no phase before', () => {
    expect(PHASES.filter((phase) => votingAllowed(phase))).toEqual(['reveal', 'discussion', 'closing']);
    expect(votingAllowed(undefined)).toBe(false);
  });
});

describe('the request that starts a vote', () => {
  it('accepts a question with two to four options, in either mode, and tidies the text', () => {
    expect(voteStartSchema.parse({ ...start, question: '  ¿Seguimos\n  así?  ' }).question).toBe('¿Seguimos así?');
    expect(voteStartSchema.safeParse({ ...start, mode: 'zones', options: ['a', 'b', 'c', 'd'] }).success).toBe(true);
    expect(clientMessages.startVote.safeParse({ ...start, noteIds: [note(1), note(2)], options: ['uno', 'dos'] }).success).toBe(true);
  });

  it('refuses a question without anything to read, too few or too many options, repeated options, repeated or too many notes and unknown fields', () => {
    for (const bad of [
      { ...start, question: '   ' },
      { ...start, question: '\u200B\u2800' },
      { ...start, question: 'x'.repeat(121) },
      { ...start, options: ['solo'] },
      { ...start, options: ['a', 'b', 'c', 'd', 'e'] },
      { ...start, options: ['Sí', 'sí'] },
      { ...start, options: ['a', ''] },
      { ...start, noteIds: [note(1), note(1)] },
      { ...start, noteIds: [note(1), note(2), note(3), note(4), note(5)] },
      { ...start, noteIds: ['not-an-id'] },
      { ...start, mode: 'public' },
      { ...start, voter: 'ana' },
    ]) {
      expect(voteStartSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('accepts an answer for one of the four options only', () => {
    expect(clientMessages.castVote.safeParse({ id: 'v', option: 3 }).success).toBe(true);
    for (const option of [-1, 4, 1.5, '1']) {expect(clientMessages.castVote.safeParse({ id: 'v', option }).success).toBe(false);}
    expect(clientMessages.castVote.safeParse({ id: 'v', option: 0, who: 'ana' }).success).toBe(false);
  });
});

describe('the zones of the floor', () => {
  it('lays out one zone for each option, side by side, on open floor clear of the furniture and of the lower edge of the office', () => {
    for (const count of [2, 3, 4]) {
      const zones = voteZones(count);
      expect(zones).toHaveLength(count);
      zones.forEach((zone, index) => {
        expect(zone.x).toBeGreaterThanOrEqual(FLOOR_BOUNDS.left);
        expect(zone.x + zone.width).toBeLessThanOrEqual(FLOOR_BOUNDS.right);
        // The camera keeps 80 under whoever stands in a zone, and the buttons at the lower edge take the last 40, so the spots where people stand must end 40 above the lowest the view can be.
        const lowest = zoneSpot(count, index, [1, 1]);
        const highest = zoneSpot(count, index, [0, 0]);
        expect(lowest.y).toBeLessThanOrEqual(highest.y + 80 - 40);
        expect(zone.y + zone.height).toBeLessThanOrEqual(WORLD.height - 80);
        for (const solid of OBSTACLES) {
          const apart = zone.x >= solid.x + solid.width || solid.x >= zone.x + zone.width || zone.y >= solid.y + solid.height || solid.y >= zone.y + zone.height;
          expect(apart, `zone ${index} of ${count} against the obstacle at ${solid.x},${solid.y}`).toBe(true);
        }
        const next = zones[index + 1];
        if (next) {expect(next.x).toBeGreaterThan(zone.x + zone.width);}
      });
    }
    // Four zones fit in what a 1024 pixel window shows at the whole zoom of 2.
    const four = voteZones(4);
    expect(four[3]!.x + four[3]!.width - four[0]!.x).toBeLessThanOrEqual(1024 / 2);
  });

  it('finds the zone that a point is in, and none between zones or outside them', () => {
    const [left, right] = voteZones(2) as [ReturnType<typeof voteZones>[number], ReturnType<typeof voteZones>[number]];
    expect(zoneAt(2, { x: left.x + 10, y: left.y + 10 })).toBe(0);
    expect(zoneAt(2, { x: right.x + right.width - 1, y: right.y + right.height - 1 })).toBe(1);
    expect(zoneAt(2, { x: left.x + left.width + 5, y: left.y + 10 })).toBe(-1);
    expect(zoneAt(2, { x: left.x + 10, y: left.y - 1 })).toBe(-1);
    expect(zoneAt(2, { x: 0, y: 0 })).toBe(-1);
  });

  it('sends a person to a spot that is inside the zone and away from its edge, and spreads people with the seed', () => {
    for (const count of [2, 3, 4]) {
      for (let index = 0; index < count; index += 1) {
        for (const seed of [[0, 0], [0.5, 0.5], [0.999, 0.999]] as [number, number][]) {
          const spot = zoneSpot(count, index, seed);
          expect(zoneAt(count, spot)).toBe(index);
          const zone = voteZones(count)[index]!;
          expect(spot.x - zone.x).toBeGreaterThanOrEqual(20);
          expect(zone.x + zone.width - spot.x).toBeGreaterThanOrEqual(20);
        }
      }
    }
    expect(zoneSpot(2, 0, [0, 0])).not.toEqual(zoneSpot(2, 0, [0.9, 0.9]));
    expect(() => zoneSpot(2, 2)).toThrow(RangeError);
  });

  it('counts the people in each zone and leaves out those who stand anywhere else', () => {
    const [a, b] = [zoneSpot(2, 0), zoneSpot(2, 1)];
    expect(countZones(2, [a!, a!, b!, { x: 5, y: 5 }])).toEqual([2, 1]);
    expect(countZones(3, [])).toEqual([0, 0, 0]);
  });
});

describe('reading the vote of the room', () => {
  const view: VoteView = { id: 'v', question: 'q', mode: 'zones', options: ['a', 'b'], noteIds: [], status: 'open', answered: 0, totals: null, eligible: null, saved: true };

  it('reads what the room writes, and nothing else', () => {
    expect(readVote(JSON.stringify(view))).toEqual(view);
    expect(readVote('')).toBeNull();
    expect(readVote('{')).toBeNull();
    expect(readVote(JSON.stringify({ ...view, options: ['a'] }))).toBeNull();
    expect(readVote(JSON.stringify({ ...view, mode: 'public' }))).toBeNull();
  });
});
