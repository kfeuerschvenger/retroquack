/**
 * What the office does when an object is used, as data: which pictures and offsets, for how long. `ResponsePlayer` plays any row of it. A new response is a new row.
 */

/** One picture of a track: how long it stays, which frame it shows and how far from its place, in whole world pixels. */
export interface Step {
  ms: number;
  frame?: number;
  dx?: number;
  dy?: number;
}

/** A picture that appears next to an object for a response, away from its place. A floor one lies under everything that stands, and the other just over its object. */
export interface Extra {
  sheet: string;
  dx: number;
  dy: number;
  originX: number;
  originY: number;
  floor: boolean;
}

export const EXTRAS = {
  /** The wave that runs over the floor from the foot of the red button. */
  ring: { sheet: 'impact-ring', dx: 0, dy: -2, originX: 0.5, originY: 0.5, floor: true },
  /** Rises from the top of the coffee machine, which stands at the left of its counter, over the window behind it. */
  steam: { sheet: 'coffee-steam', dx: -18, dy: -70, originX: 0.5, originY: 1, floor: false },
} as const satisfies Record<string, Extra>;

export type ExtraName = keyof typeof EXTRAS;

/** A run of steps of the object itself, or of an extra when it names one. A `sheet` shows frames of it in place of the picture of the object. */
export interface Track {
  extra?: ExtraName;
  sheet?: string;
  delay?: number;
  steps: readonly Step[];
}

/** `still` is what reduced motion shows in place of `tracks`: changes of picture alone, or nothing. */
export interface ResponseRow {
  tracks: readonly Track[];
  still: readonly Track[];
}

const BUTTON = 'red-button-press';
const CRATE = 'duck-crate-pop';
const COUNTER = 'coffee-counter-shake';

/** Half sunk, sunk and half sunk again, after which the button is at rest. */
const PRESS: readonly Step[] = [{ ms: 40, frame: 1 }, { ms: 90, frame: 2 }, { ms: 60, frame: 1 }];
/** A jammed button only goes half way, rattles there, and there is no wave. Without the rattle two pixels of travel are easy to miss. */
const JAM: readonly Step[] = [{ ms: 50, frame: 1 }, { ms: 40, frame: 1, dx: -1 }, { ms: 40, frame: 1, dx: 1 }, { ms: 70, frame: 1 }];
const STILL_JAM: readonly Step[] = [{ ms: 200, frame: 1 }];
const RING_MS = 60;
const RING: readonly Step[] = Array.from({ length: 3 }, (_, frame) => ({ ms: RING_MS, frame }));

/** The frames of the coffee counter as it serves: the machine in the air with its lamps on, down with them off, and down with them on. */
const BREW_UP = 1;
const BREW_DARK = 2;
const BREW_LIT = 3;
const BEAT_MS = 150;
const BEATS = 5;
/** The machine jumps and blinks as it pours, for as long as its steam rises, since a track that ends first would leave its last frame on. */
const BREW: readonly Step[] = Array.from({ length: BEATS }, () => [{ ms: BEAT_MS, frame: BREW_UP }, { ms: BEAT_MS, frame: BREW_DARK }]).flat();

const STEAM_MS = 150;
const STEAM_FRAMES = 10;
const STEAM: readonly Step[] = Array.from({ length: STEAM_FRAMES }, (_, frame) => ({ ms: STEAM_MS, frame }));
/** What shows with reduced motion: the steam at its fullest and the machine lit and pouring, for as long as it serves. */
const STILL_STEAM: readonly Step[] = [{ ms: STEAM_MS * STEAM_FRAMES, frame: 5 }];
const STILL_BREW: readonly Step[] = [{ ms: STEAM_MS * STEAM_FRAMES, frame: BREW_LIT }];

/** A hop and a smaller one. */
const HOP: readonly Step[] = [{ ms: 50, dy: -3 }, { ms: 50, dy: -5 }, { ms: 50, dy: -3 }, { ms: 50, dy: 0 }, { ms: 50, dy: -2 }];
/** The seat gives under the weight and comes back. */
const GIVE: readonly Step[] = [{ ms: 60, dy: 2 }, { ms: 60, dy: 3 }, { ms: 60, dy: 2 }, { ms: 60, dy: 1 }];

export const RESPONSES = {
  press: {
    tracks: [{ sheet: BUTTON, steps: PRESS }, { extra: 'ring', delay: 40, steps: RING }],
    still: [{ sheet: BUTTON, steps: [{ ms: 190, frame: 2 }] }],
  },
  jam: { tracks: [{ sheet: BUTTON, steps: JAM }], still: [{ sheet: BUTTON, steps: STILL_JAM }] },
  serve: {
    tracks: [{ sheet: COUNTER, steps: BREW }, { extra: 'steam', steps: STEAM }],
    still: [{ sheet: COUNTER, steps: STILL_BREW }, { extra: 'steam', steps: STILL_STEAM }],
  },
  pop: {
    tracks: [{ sheet: CRATE, steps: [{ ms: 70, frame: 1 }, { ms: 110, frame: 2 }, { ms: 80, frame: 3 }] }],
    // The frame of the duck that is out is drawn shaken a pixel to the right, which is taken back here.
    still: [{ sheet: CRATE, steps: [{ ms: 260, frame: 2, dx: -1 }] }],
  },
  bounce: { tracks: [{ steps: HOP }], still: [] },
  dip: { tracks: [{ steps: GIVE }], still: [] },
} as const satisfies Record<string, ResponseRow>;

export type ResponseName = keyof typeof RESPONSES;
