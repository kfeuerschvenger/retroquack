import { CATALOGUE, dyesOf, findPiece, type Category, type Look } from '@retroquack/shared';

/** The first colour of a piece that had none. */
const FIRST_DYES = { body: 'light', hair: 'chestnut', cloth: 'teal', metal: 'steel', eye: 'brown' };

const HAIRY = ['hair', 'eyebrows', 'beard'] as const satisfies readonly Category[];

/** Heads that are put on without hair, because it covers their ears, horns or shape. Hair can still be added afterwards. */
const BARE_HEADS = new Set(['lizard', 'wolf', 'minotaur', 'rabbit', 'mouse', 'pig', 'sheep', 'alien', 'skeleton', 'pumpkin']);

/** What a bare head leaves aside, to put it back with the next head. */
export type SpareHair = Pick<Look['wear'], 'hair' | 'eyebrows'>;

/** Changes the head, and the hair with it when one of the two heads goes bare. */
export function wearHead(look: Look, name: string, spare: SpareHair): Look {
  const next = wearPiece(look, 'head', name);
  const wasBare = BARE_HEADS.has(look.wear.head?.piece ?? '');
  if (BARE_HEADS.has(name) === wasBare) {return next;}
  const wear = { ...next.wear };
  if (wasBare) {return { ...next, wear: { ...spare, ...wear } };}
  delete wear.hair;
  delete wear.eyebrows;
  return { ...next, wear };
}

/** Puts a piece on, or takes it off. It keeps the colour when the new piece has it. */
export function wearPiece(look: Look, category: Category, name: string | null): Look {
  const wear = { ...look.wear };
  const piece = name ? findPiece(category, name) : undefined;
  if (!name || !piece) {
    delete wear[category];
    return { ...look, wear };
  }
  const dyes = dyesOf(category, piece);
  const material = piece.dye?.material;
  if (dyes.length === 0 || !material) {
    wear[category] = { piece: name };
  } else {
    const hairDye = HAIRY.map((other) => look.wear[other]?.dye).find(Boolean);
    const wanted = [look.wear[category]?.dye, material === 'hair' ? hairDye : undefined, FIRST_DYES[material]];
    wear[category] = { piece: name, dye: wanted.find((dye) => dye && dyes.includes(dye)) ?? dyes[0] };
  }
  return { ...look, skin: category === 'head' ? skinFor(look, name) : look.skin, wear };
}

/** A skin that is the natural colour of the old head becomes the one of the new head, so an orc starts green. A chosen skin stays. */
function skinFor(look: Look, head: string): string {
  const natural = (name: string | undefined) => (name ? findPiece('head', name)?.dye?.from : undefined) ?? 'light';
  return look.skin === natural(look.wear.head?.piece) ? natural(head) : look.skin;
}

/** Changes the colour of a piece. Hair, eyebrows and beard change together while they match. */
export function dyePiece(look: Look, category: Category, dye: string): Look {
  const previous = look.wear[category];
  if (!previous) {return look;}
  const wear = { ...look.wear, [category]: { ...previous, dye } };
  if ((HAIRY as readonly Category[]).includes(category)) {
    for (const other of HAIRY) {
      const item = look.wear[other];
      if (item && item.dye === previous.dye) {wear[other] = { ...item, dye };}
    }
  }
  return { ...look, wear };
}

/** The colour that stands for a palette on a button. */
export function swatch(material: keyof typeof CATALOGUE.palettes, dye: string): string {
  const ramp = CATALOGUE.palettes[material][dye];
  return ramp[Math.floor(ramp.length / 2)];
}
