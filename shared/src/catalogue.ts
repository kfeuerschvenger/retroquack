import data from './catalogue.json' with { type: 'json' };

export const BODIES = ['broad', 'slim'] as const;
export type Body = (typeof BODIES)[number];

export const MATERIALS = ['body', 'hair', 'cloth', 'metal', 'eye'] as const;
export type Material = (typeof MATERIALS)[number];

/** The categories of the character editor, in the order it shows them. */
export const CATEGORIES = ['head', 'hair', 'eyebrows', 'beard', 'glasses', 'hat', 'top', 'outerwear', 'shoulders', 'neck', 'bottom', 'shoes', 'extra'] as const;
export type Category = (typeof CATEGORIES)[number];

/** A character always has these, so nobody enters the office undressed. */
export const REQUIRED_CATEGORIES = ['head', 'top', 'bottom'] as const satisfies readonly Category[];

/** An item of the catalogue, written by `tools/pixelart/lpc_import.py`. */
export interface Piece {
  layers: readonly { files: Record<Body, string>; z: number }[];
  /** The palette it is drawn in, or nothing when its colours are fixed. */
  dye?: { material: Material; from: string };
  /** Whether it shows eyes, which take the eye colour of the character. */
  eyes?: boolean;
  /** Whether its sheets have rows of a wing flap under those of the animations. */
  flap?: boolean;
}

interface Catalogue {
  frame: number;
  columns: number;
  animations: Record<Animation, number>;
  palettes: Record<Material, Record<string, readonly string[]>>;
  body: Piece;
  pieces: Record<Category, Record<string, Piece>>;
}

export type Animation = 'idle' | 'walk' | 'run' | 'sit' | 'emote';

export const CATALOGUE = data as Catalogue;

/** The palette in which every eye of the source art is drawn. */
export const SOURCE_EYES = 'blue';

export function isRequired(category: Category): boolean {
  return (REQUIRED_CATEGORIES as readonly Category[]).includes(category);
}

/** Finds a piece, and ignores names that objects inherit, such as `constructor`. */
export function findPiece(category: Category, name: string): Piece | undefined {
  const group = CATALOGUE.pieces[category];
  return Object.hasOwn(group, name) ? group[name] : undefined;
}

export function hasDye(material: Material, name: string): boolean {
  return Object.hasOwn(CATALOGUE.palettes[material], name);
}

/** The colours a piece can take of its own. A head always takes the colour of the skin. */
export function dyesOf(category: Category, piece: Piece): string[] {
  return piece.dye && category !== 'head' ? Object.keys(CATALOGUE.palettes[piece.dye.material]) : [];
}
