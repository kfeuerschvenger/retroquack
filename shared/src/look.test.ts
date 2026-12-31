import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BODIES, CATALOGUE, CATEGORIES, dyesOf } from './catalogue.ts';
import { DEFAULT_LOOK, lookSchema, paintedLayers, randomLook, type Look } from './look.ts';
import { nameSchema } from './protocol.ts';

const sheets = fileURLToPath(new URL('../../client/public/assets/lpc/', import.meta.url));

/** Where a PNG file says how tall its image is. */
const PNG_HEIGHT_AT = 20;
/** Twenty rows of animations and four of the flap, of 64 px each. */
const FLAP_SHEET_HEIGHT = 24 * 64;

/** A repeatable source of random numbers. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe('the flap', () => {
  it('is in the sheets of the two pairs of wings and in no other', () => {
    const flapping = CATEGORIES.flatMap((category) => Object.entries(CATALOGUE.pieces[category]).filter(([, piece]) => piece.flap).map(([name]) => name));
    expect(flapping.sort()).toEqual(['bat_wings', 'wings']);
  });

  it('has its rows at the bottom of every committed sheet of the pieces that can flap', () => {
    const pieces = CATEGORIES.flatMap((category) => Object.values(CATALOGUE.pieces[category])).filter((piece) => piece.flap);
    const files = pieces.flatMap((piece) => piece.layers.flatMap((layer) => BODIES.map((body) => layer.files[body])));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {expect(readFileSync(sheets + file).readUInt32BE(PNG_HEIGHT_AT), file).toBe(FLAP_SHEET_HEIGHT);}
  });

  it('marks the layers of the wings of a character, and no other', () => {
    const look = { ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, extra: { piece: 'wings', dye: 'light' } } };
    expect(paintedLayers(look).filter((layer) => layer.flap).map((layer) => layer.file)).toEqual(['extra-wings-2.png', 'extra-wings.png']);
    expect(paintedLayers(DEFAULT_LOOK).some((layer) => 'flap' in layer)).toBe(false);
  });
});

describe('the catalogue', () => {
  it('has every sheet, on both bodies', () => {
    const pieces = [CATALOGUE.body, ...CATEGORIES.flatMap((category) => Object.values(CATALOGUE.pieces[category]))];
    const files = pieces.flatMap((piece) => piece.layers.flatMap((layer) => BODIES.map((body) => layer.files[body])));
    expect(files.filter((file) => !existsSync(sheets + file))).toEqual([]);
  });

  it('draws every piece in every colour it offers', () => {
    for (const category of CATEGORIES) {
      for (const [piece, entry] of Object.entries(CATALOGUE.pieces[category])) {
        for (const dye of dyesOf(category, entry).length ? dyesOf(category, entry) : [undefined]) {
          const look: Look = { ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, [category]: dye ? { piece, dye } : { piece } } };
          expect(lookSchema.safeParse(look).error, `${category} ${piece} ${dye}`).toBeUndefined();
          for (const { ramps } of paintedLayers(look)) {for (const { from, to } of ramps) {expect(to).toHaveLength(from.length);}}
        }
      }
    }
  });
});

describe('paintedLayers', () => {
  it('puts back hair behind the body and the hat on top', () => {
    const files = paintedLayers({
      ...DEFAULT_LOOK,
      wear: { ...DEFAULT_LOOK.wear, hair: { piece: 'ponytail', dye: 'red' }, hat: { piece: 'wizard', dye: 'purple' } },
    }).map((layer) => layer.file);
    expect(files[0]).toBe('hair-ponytail-2.png');
    expect(files.at(-1)).toBe('hat-wizard.png');
  });

  it('marks what turns with the head, and nothing under a hood that covers the shoulders', () => {
    const turning = (hat: string) => paintedLayers({ ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, hat: { piece: hat } } }).filter((layer) => layer.head).length;
    expect(turning('wizard')).toBeGreaterThan(1);
    expect(turning('hood')).toBe(0);
  });

  it('gives the head the colour of the skin', () => {
    const head = paintedLayers({ ...DEFAULT_LOOK, skin: 'green' }).find((layer) => layer.file.startsWith('head-human'))!;
    expect(head.ramps[0].to).toBe(CATALOGUE.palettes.body.green);
  });
});

describe('lookSchema', () => {
  const wearing = (wear: object) => ({ ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, ...wear } });

  it.each([
    ['a missing top', wearing({ top: undefined })],
    ['an unknown piece', wearing({ hat: { piece: 'invisible', dye: 'red' } })],
    ['an inherited name', wearing({ hat: { piece: 'constructor' } })],
    ['an unknown colour', wearing({ hat: { piece: 'wizard', dye: 'plaid' } })],
    ['a missing colour', wearing({ hat: { piece: 'wizard' } })],
    ['a colour on a fixed piece', wearing({ hat: { piece: 'crown', dye: 'red' } })],
    ['an unknown category', wearing({ jetpack: { piece: 'big' } })],
    ['an unknown skin', { ...DEFAULT_LOOK, skin: 'toString' }],
  ])('rejects %s', (_name, look) => {
    expect(lookSchema.safeParse(look).success).toBe(false);
  });
});

describe('randomLook', () => {
  it('always rolls a valid character', () => {
    const random = seeded(7);
    for (let roll = 0; roll < 500; roll += 1) {
      expect(lookSchema.safeParse(randomLook(DEFAULT_LOOK, new Set(), random)).error).toBeUndefined();
    }
  });

  it('leaves locked parts alone, empty ones included', () => {
    const random = seeded(3);
    for (let roll = 0; roll < 50; roll += 1) {
      const look = randomLook(DEFAULT_LOOK, new Set(['hair', 'hat', 'skin']), random);
      expect(look.wear.hair).toEqual(DEFAULT_LOOK.wear.hair);
      expect(look.wear.hat).toBeUndefined();
      expect(look.skin).toBe(DEFAULT_LOOK.skin);
    }
  });
});

describe('nameSchema', () => {
  it('tidies up spaces and invisible characters', () => {
    expect(nameSchema.parse('  Ana \n\u202e  Paula\u200b ')).toBe('Ana Paula');
  });

  it('keeps joined emoji in one piece', () => {
    const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}';
    expect(nameSchema.parse(`Ana ${family}`)).toBe(`Ana ${family}`);
  });

  it.each(['', '   ', '\u200b\u200b', '\u3164', '\u2800', '\u034f', '\u200d', 'x'.repeat(21)])('rejects %j', (name) => {
    expect(nameSchema.safeParse(name).success).toBe(false);
  });
});
