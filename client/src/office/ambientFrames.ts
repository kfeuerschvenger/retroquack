/**
 * Which picture each thing that moves on its own shows at a moment. Every one is a function of the time alone, so it needs no memory, two pages with one clock agree, and a tab that comes back shows the present without playing what it missed.
 */
import { noise } from './noise.ts';

export type Computer = 'monitor' | 'laptop';

/** A program of a screen. Its place in the list is its row in the sheets of the screens. */
interface Program {
  /** Its steps on each computer. */
  monitor: number;
  laptop: number;
  stepMs: number;
  /** Whether it stays on its last step, or starts over. */
  holds: boolean;
  /** Whether its last step, and not its first, is the one that shows with reduced motion. */
  restsAtEnd: boolean;
}

export const PROGRAMS = {
  code: { monitor: 12, laptop: 8, stepMs: 500, holds: false, restsAtEnd: false },
  tests: { monitor: 6, laptop: 5, stepMs: 600, holds: true, restsAtEnd: true },
  chart: { monitor: 7, laptop: 5, stepMs: 500, holds: true, restsAtEnd: true },
  spreadsheet: { monitor: 5, laptop: 5, stepMs: 900, holds: false, restsAtEnd: false },
  duckLogo: { monitor: 24, laptop: 12, stepMs: 200, holds: false, restsAtEnd: false },
  blueScreen: { monitor: 4, laptop: 4, stepMs: 600, holds: false, restsAtEnd: true },
} as const satisfies Record<string, Program>;

export type ProgramName = keyof typeof PROGRAMS;
const PROGRAM_NAMES = Object.keys(PROGRAMS) as ProgramName[];
/** The columns of each sheet of screens, which are the steps of its longest program. */
const COLUMNS: Record<Computer, number> = { monitor: 24, laptop: 12 };

/** What a screen shows most of the time, one after the other. */
const WORK: readonly ProgramName[] = ['code', 'tests', 'chart', 'spreadsheet'];
/** How long each screen keeps a program. They differ, so that the screens never change together for long. */
const KEEP = [{ ms: 11_000 }, { ms: 13_500 }, { ms: 9_500 }];
const KEEP_OFFSET_MS = 4_300;
/**
 * The duck logo and the blue screen are rare sights, and the screens take turns to be allowed one: only the first program that a screen starts within its own turn may be one. A turn outlasts every program, so what is on the screens at a moment started within two turns, and at most two screens show a rare sight.
 */
const TURN_MS = 20_000;
const SCREENS = KEEP.length;
/** Shares of the turns that end in a duck logo and in a blue screen. The rest show work as always. */
const LOGO_SHARE = 0.5;
const BLUE_SHARE = 0.2;

export interface Showing {
  program: ProgramName;
  /** Milliseconds since it came on. */
  age: number;
}

function rareSight(screen: number, slot: number): ProgramName | null {
  const roll = noise(screen, slot);
  if (roll < LOGO_SHARE) {return 'duckLogo';}
  return roll < LOGO_SHARE + BLUE_SHARE ? 'blueScreen' : null;
}

/** What a screen shows at a time. Screens are numbered from 0. */
export function showingAt(screen: number, time: number): Showing {
  const keep = KEEP[screen % SCREENS]?.ms ?? TURN_MS;
  const shifted = time + screen * KEEP_OFFSET_MS;
  const slot = Math.floor(shifted / keep);
  const age = shifted - slot * keep;
  const start = time - age;
  const firstOfItsTurn = Math.floor(start / TURN_MS) % SCREENS === screen % SCREENS && start % TURN_MS < keep;
  const work = WORK[(slot + screen) % WORK.length] ?? 'code';
  return { program: (firstOfItsTurn ? rareSight(screen, slot) : null) ?? work, age };
}

function stepOf(shown: Program, steps: number, age: number, reducedMotion: boolean): number {
  if (reducedMotion) {return shown.restsAtEnd ? steps - 1 : 0;}
  const passed = Math.floor(age / shown.stepMs);
  return shown.holds ? Math.min(passed, steps - 1) : passed % steps;
}

/** The frame of the sheet of its computer that a screen shows. With reduced motion the program changes and does not move. */
export function screenFrame(screen: number, computer: Computer, time: number, reducedMotion: boolean): number {
  const { program: name, age } = showingAt(screen, time);
  const shown = PROGRAMS[name];
  return PROGRAM_NAMES.indexOf(name) * COLUMNS[computer] + stepOf(shown, shown[computer], age, reducedMotion);
}

const DIAL = 60;
const HOURS = 12;
const PER_HOUR = DIAL / HOURS;
const MINUTES_PER_STEP = DIAL / PER_HOUR;

export type Hand = 'hour' | 'minute' | 'second';
/** The row of each hand in the sheet of the hands, which holds its 60 positions. */
const HAND_ROWS: Record<Hand, number> = { hour: 0, minute: 1, second: 2 };

/** The frame of a hand at a moment, in the time zone of this browser. */
export function handFrame(hand: Hand, time: number): number {
  const date = new Date(time);
  const positions: Record<Hand, number> = {
    hour: (date.getHours() % HOURS) * PER_HOUR + Math.floor(date.getMinutes() / MINUTES_PER_STEP),
    minute: date.getMinutes(),
    second: date.getSeconds(),
  };
  return HAND_ROWS[hand] * DIAL + positions[hand];
}

/** The water cooler glugs now and then: how often, and how long each of the frames of a glug stays. */
const GLUG_PERIOD_MS = 4000;
const GLUG_STEP_MS = 200;
const GLUG_FRAMES = 3;

export function coolerFrame(time: number): number {
  const step = Math.floor((time % GLUG_PERIOD_MS) / GLUG_STEP_MS);
  return step < GLUG_FRAMES ? step + 1 : 0;
}

/** How long a plant stays moved, how often each one does, and how far apart they start. */
const SWAY_MS = 900;
const SWAYS = [{ periodMs: 2600 }, { periodMs: 3400 }, { periodMs: 2900 }, { periodMs: 3100 }];
const SWAY_APART_MS = 700;

/** The frame of a plant, given the one that shows it at rest. The moved ones are a row further down its sheet. */
export function plantFrame(rest: number, time: number): number {
  const period = SWAYS[rest % SWAYS.length]?.periodMs ?? SWAY_MS;
  return (time + rest * SWAY_APART_MS) % period < SWAY_MS ? rest + SWAYS.length : rest;
}

const STEAM_STEP_MS = 300;
const STEAM_FRAMES = 4;

/** The frame of the wisp over a warm mug. */
export const steamFrame = (time: number): number => Math.floor(time / STEAM_STEP_MS) % STEAM_FRAMES;

/** A sleeping duck: which way its breath is, and which "z" shows over it, or none. */
export interface Doze {
  breath: number;
  z: number | null;
}

const BREATH_MS = 1300;
/** A breath is in or out. */
const BREATHS = 2;
const Z_MS = 600;
/** The sizes of the "z", which are followed by a moment without one. */
const Z_SIZES = 3;
const MIDDLE_Z = 1;
const STILL_DOZE: Doze = { breath: 0, z: MIDDLE_Z };

export function dozeAt(time: number, reducedMotion: boolean): Doze {
  if (reducedMotion) {return STILL_DOZE;}
  const step = Math.floor(time / Z_MS) % (Z_SIZES + 1);
  return { breath: Math.floor(time / BREATH_MS) % BREATHS, z: step < Z_SIZES ? step : null };
}
