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

/** The longest name of a piece or of a dye. */
const NAME_MAX = 40;

const worn = z.strictObject({ piece: z.string().max(NAME_MAX), dye: z.string().max(NAME_MAX).optional() });

/** What is wrong with the piece that a character wears in a category, or nothing when it can be drawn. */
function wearProblem(category: Category, item: Worn | undefined): string | undefined {
  if (!item) {return isRequired(category) ? `${category} is missing` : undefined;}
  const piece = findPiece(category, item.piece);
  if (!piece) {return `unknown ${category}`;}
  const dyes = dyesOf(category, piece);
  const fits = dyes.length === 0 ? item.dye === undefined : item.dye !== undefined && dyes.includes(item.dye);
  return fits ? undefined : `wrong colour for ${category}`;
}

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
      const message = wearProblem(category, wear[category]);
      if (message) {context.addIssue({ code: 'custom', message });}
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
  /** Whether the sheet has rows of a wing flap. */
  flap?: boolean;
  /** Whether it is worn on the head, and so turns with it. */
  head?: boolean;
}

/** The categories that a head carries with it when it turns. */
const ON_THE_HEAD: ReadonlySet<Category> = new Set(['head', 'eyebrows', 'hair', 'beard', 'glasses', 'hat']);
/** The hat that also covers the shoulders. A head in it does not turn, because the shoulders would go with it. */
const DRAPED_HAT = 'hood';

/** Lists the sheets of a character from the one at the back to the one at the front, with the colours each one needs. */
export function paintedLayers(look: Look): PaintedLayer[] {
  const { palettes } = CATALOGUE;
  const turns = look.wear.hat?.piece !== DRAPED_HAT;
  const paint = (piece: Piece, dye: string | undefined, head = false): PaintedLayer[] => {
    const ramps: Ramp[] = [];
    if (piece.dye && dye) {
      const palette = palettes[piece.dye.material];
      ramps.push({ from: palette[piece.dye.from], to: palette[dye] });
    }
    if (piece.eyes) {ramps.push({ from: palettes.eye[SOURCE_EYES], to: palettes.eye[look.eyes] });}
    return piece.layers.map(({ files, z: depth }) => ({ file: files[look.body], z: depth, ramps, ...(piece.flap && { flap: true }), ...(head && { head: true }) }));
  };
  const layers = paint(CATALOGUE.body, look.skin);
  for (const category of CATEGORIES) {
    const item = look.wear[category];
    const piece = item && findPiece(category, item.piece);
    if (piece) {layers.push(...paint(piece, category === 'head' ? look.skin : item.dye, turns && ON_THE_HEAD.has(category)));}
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
/** How likely a roll is a person and not one of the other beings of the catalogue. */
const HUMAN_CHANCE = 0.75;
const PEOPLE = ['human', 'human', 'human', 'plump', 'gaunt', 'elder'];
const SKINS = ['light', 'light', 'amber', 'olive', 'taupe', 'bronze', 'brown', 'black'];

/** Everything the dice can leave alone. */
export type Part = Category | 'body' | 'skin' | 'eyes';

/** Rolls a character. Most results are people, and some are not. Locked parts keep what `current` has. */
export function randomLook(current: Look, locked: ReadonlySet<Part> = new Set(), random: () => number = Math.random): Look {
  const pick = <T>(options: readonly T[]): T => options[Math.floor(random() * options.length)];
  const human = random() < HUMAN_CHANCE;
  const hairDye = pick(Object.keys(CATALOGUE.palettes.hair));
  const skins = human ? SKINS : Object.keys(CATALOGUE.palettes.body);
  const wear = rollWear(current, locked, human, hairDye, random, pick);
  return {
    body: locked.has('body') ? current.body : pick(BODIES),
    skin: locked.has('skin') ? current.skin : pick(skins),
    eyes: locked.has('eyes') ? current.eyes : pick(Object.keys(CATALOGUE.palettes.eye)),
    wear,
  };
}

type Pick = <T>(options: readonly T[]) => T;

/** Rolls what a character wears, category by category, in catalogue order. A locked category keeps what the current look has. */
function rollWear(current: Look, locked: ReadonlySet<Part>, human: boolean, hairDye: string, random: () => number, pick: Pick): Look['wear'] {
  const wear: Look['wear'] = {};
  for (const category of CATEGORIES) {
    const item = locked.has(category) ? keptItem(current, category) : rollItem(category, human, hairDye, random, pick);
    if (item) {wear[category] = item;}
  }
  return wear;
}

/** What a locked category keeps from the current look, which is nothing when it is empty. */
function keptItem(current: Look, category: Category): Worn | undefined {
  return current.wear[category] || undefined;
}

/** Rolls one category: the dice may leave it empty, otherwise it picks a piece and its colour. */
function rollItem(category: Category, human: boolean, hairDye: string, random: () => number, pick: Pick): Worn | undefined {
  if (!isRequired(category) && random() >= (CHANCES[category] ?? 1)) {return undefined;}
  const name = category === 'head' && human ? pick(PEOPLE) : pick(Object.keys(CATALOGUE.pieces[category]));
  const piece = findPiece(category, name);
  if (!piece) {throw new Error(`The catalogue has no ${name} in ${category}`);}
  const dyes = dyesOf(category, piece);
  if (dyes.length === 0) {return { piece: name };}
  // Hair, eyebrows and beard share a colour, because three different ones rarely look intended.
  const dye = piece.dye?.material === 'hair' ? hairDye : pick(dyes);
  return dye ? { piece: name, dye } : { piece: name };
}
