import { z } from 'zod';
import { BODIES, CATALOGUE, CATEGORIES, dyesOf, findPiece, hasDye, isRequired, SOURCE_EYES, type Body, type Category, type Piece } from './catalogue.ts';

/** A piece that a character wears, with its colour when the piece can be dyed. */
export interface Worn {
  piece: string;
  dye?: string;
}

/** The whole description of a character. It travels between browsers, and each one draws it from the catalogue. */
export interface Look {
  body: Body;
  skin: string;
  eyes: string;
  wear: Partial<Record<Category, Worn>>;
}

const worn = z.strictObject({ piece: z.string().max(40), dye: z.string().max(40).optional() });

/** Accepts only characters that the catalogue can draw. */
export const lookSchema = z
  .strictObject({
    body: z.enum(BODIES),
    skin: z.string().refine((name) => hasDye('body', name), 'unknown skin'),
    eyes: z.string().refine((name) => hasDye('eye', name), 'unknown eyes'),
    wear: z.partialRecord(z.enum(CATEGORIES), worn),
  })
  .superRefine(({ wear }, context) => {
    for (const category of CATEGORIES) {
      const item = wear[category];
      if (!item) {
        if (isRequired(category)) context.addIssue({ code: 'custom', message: `${category} is missing` });
        continue;
      }
      const piece = findPiece(category, item.piece);
      if (!piece) {
        context.addIssue({ code: 'custom', message: `unknown ${category}` });
        continue;
      }
      const dyes = dyesOf(category, piece);
      const fits = dyes.length === 0 ? item.dye === undefined : item.dye !== undefined && dyes.includes(item.dye);
      if (!fits) context.addIssue({ code: 'custom', message: `wrong colour for ${category}` });
    }
  });

export const DEFAULT_LOOK: Look = {
  body: 'broad',
  skin: 'light',
  eyes: 'brown',
  wear: {
    head: { piece: 'human' },
    hair: { piece: 'messy1', dye: 'chestnut' },
    eyebrows: { piece: 'thin', dye: 'chestnut' },
    top: { piece: 'shirt', dye: 'teal' },
    bottom: { piece: 'pants', dye: 'navy' },
    shoes: { piece: 'shoes', dye: 'brown' },
  },
};

/** Replaces one colour ramp with another, position by position. */
export interface Ramp {
  from: readonly string[];
  to: readonly string[];
}

export interface PaintedLayer {
  file: string;
  z: number;
  ramps: Ramp[];
}

/** Lists the sheets of a character from the one at the back to the one at the front, with the colours each one needs. */
export function paintedLayers(look: Look): PaintedLayer[] {
  const { palettes } = CATALOGUE;
  const paint = (piece: Piece, dye: string | undefined): PaintedLayer[] => {
    const ramps: Ramp[] = [];
    if (piece.dye && dye) {
      const palette = palettes[piece.dye.material];
      ramps.push({ from: palette[piece.dye.from], to: palette[dye] });
    }
    if (piece.eyes) ramps.push({ from: palettes.eye[SOURCE_EYES], to: palettes.eye[look.eyes] });
    return piece.layers.map(({ files, z }) => ({ file: files[look.body], z, ramps }));
  };
  const layers = paint(CATALOGUE.body, look.skin);
  for (const category of CATEGORIES) {
    const item = look.wear[category];
    const piece = item && findPiece(category, item.piece);
    if (piece) layers.push(...paint(piece, category === 'head' ? look.skin : item.dye));
  }
  return layers.sort((a, b) => a.z - b.z);
}

/** How often the dice adds each optional category. */
const CHANCES: Partial<Record<Category, number>> = {
  hair: 0.9,
  eyebrows: 0.8,
  beard: 0.25,
  glasses: 0.35,
  hat: 0.35,
  outerwear: 0.2,
  shoulders: 0.06,
  neck: 0.2,
  shoes: 0.97,
  extra: 0.07,
};
const PEOPLE = ['human', 'human', 'human', 'plump', 'gaunt', 'elder'];
const SKINS = ['light', 'light', 'amber', 'olive', 'taupe', 'bronze', 'brown', 'black'];

/** Everything the dice can leave alone. */
export type Part = Category | 'body' | 'skin' | 'eyes';

/** Rolls a character. Most results are people, and some are not. Locked parts keep what `current` has. */
export function randomLook(current: Look, locked: ReadonlySet<Part> = new Set(), random: () => number = Math.random): Look {
  const pick = <T>(options: readonly T[]): T => options[Math.floor(random() * options.length)];
  const human = random() < 0.75;
  const hairDye = pick(Object.keys(CATALOGUE.palettes.hair));
  const wear: Look['wear'] = {};
  for (const category of CATEGORIES) {
    if (locked.has(category)) {
      if (current.wear[category]) wear[category] = current.wear[category];
      continue;
    }
    if (!isRequired(category) && random() >= (CHANCES[category] ?? 1)) continue;
    const name = category === 'head' && human ? pick(PEOPLE) : pick(Object.keys(CATALOGUE.pieces[category]));
    const piece = findPiece(category, name)!;
    const dyes = dyesOf(category, piece);
    // Hair, eyebrows and beard share a colour, because three different ones rarely look intended.
    const dye = dyes.length === 0 ? undefined : piece.dye!.material === 'hair' ? hairDye : pick(dyes);
    wear[category] = dye ? { piece: name, dye } : { piece: name };
  }
  return {
    body: locked.has('body') ? current.body : pick(BODIES),
    skin: locked.has('skin') ? current.skin : pick(human ? SKINS : Object.keys(CATALOGUE.palettes.body)),
    eyes: locked.has('eyes') ? current.eyes : pick(Object.keys(CATALOGUE.palettes.eye)),
    wear,
  };
}
