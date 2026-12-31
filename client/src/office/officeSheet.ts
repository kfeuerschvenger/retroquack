import { CATALOGUE, coffeeSpeed, DIRECTIONS, paintedLayers, WALK_SPEED, type Animation, type Direction, type Look } from '@retroquack/shared';
import type { Area } from './area.ts';
import { RUNNING_CUPS } from './stance.ts';

interface Playback {
  /** The frames of the row of the source sheet, in the order they are shown. */
  steps: readonly number[];
  frameRate: number;
  /** How many more times it plays after the first, where -1 is for ever. */
  repeat: number;
}

/** The walk cycle is every frame of its row after the standing one. */
const WALK_STEPS = Array.from({ length: CATALOGUE.animations.walk - 1 }, (_, index) => index + 1);
/** The run cycle has no standing frame. */
const RUN_STEPS = Array.from({ length: CATALOGUE.animations.run }, (_, index) => index);
/** How far back the planted foot goes from one frame of the run to the next, as measured on the side views of the body. */
const RUN_STRIDE_PIXELS = 7;
/** The rate that keeps the planted foot on the floor. Everybody who runs on the floor moves at the same speed, whatever their cups. */
const RUN_FRAME_RATE = (WALK_SPEED * coffeeSpeed(RUNNING_CUPS)) / RUN_STRIDE_PIXELS;

/** The poses of a flap, which are the columns of its rows in the sheets of the wings. */
export const FLAP_POSES = { raised: 0, spread: 1, bottom: 2, recover: 3 } as const;
const { raised, spread, bottom, recover } = FLAP_POSES;
/** The wing goes down in one step for each pose and comes back up more slowly. */
const FLAP_STEPS = [raised, raised, spread, bottom, recover, recover] as const;
/** The rate of a flap that hovers, and of one that goes somewhere. */
const HOVER_FRAME_RATE = 8;
const FLIGHT_FRAME_RATE = 14;
/** How much faster than it hovers a flap beats while it goes somewhere. It is a change of pace, so that the flap goes on from where it was. */
export const FLIGHT_PACE = FLIGHT_FRAME_RATE / HOVER_FRAME_RATE;

/**
 * How the office plays each animation that it shows. The sheet of a person holds the frames named here and no others, so an animation or a frame that is added here is painted as well. Sitting is for the rider of a chair, and the flap for whoever has wings, so it is the last one and only their sheets hold it.
 */
export const OFFICE_PLAYBACK = {
  idle: { steps: [0, 0, 0, 1], frameRate: 3, repeat: -1 },
  walk: { steps: WALK_STEPS, frameRate: 11, repeat: -1 },
  run: { steps: RUN_STEPS, frameRate: RUN_FRAME_RATE, repeat: -1 },
  emote: { steps: [0, 1, 2, 2, 1, 2, 2, 2, 0], frameRate: 5, repeat: 0 },
  // The last frame of the row is the one that sits on a chair.
  sit: { steps: [2], frameRate: 1, repeat: -1 },
  flap: { steps: FLAP_STEPS, frameRate: HOVER_FRAME_RATE, repeat: -1 },
} as const satisfies Partial<Record<Animation | 'flap', Playback>>;

export type OfficeAnimation = keyof typeof OFFICE_PLAYBACK;

export const OFFICE_ANIMATIONS = Object.keys(OFFICE_PLAYBACK) as OfficeAnimation[];

/** What one frame of the sheet shows: a step of the row that the source sheet has for an animation and a direction. */
export interface OfficeFrame {
  readonly animation: OfficeAnimation;
  readonly direction: Direction;
  readonly step: number;
  /** Set on a glance, which is the standing pose of a body that faces this way under a head that faces `direction`. */
  readonly body?: Direction;
}

/** The animations that somebody without wings has. */
const GROUNDED_ANIMATIONS = OFFICE_ANIMATIONS.filter((animation) => animation !== 'flap');

/** The animations of a person, with or without wings. */
export const officeAnimations = (winged: boolean): readonly OfficeAnimation[] => (winged ? OFFICE_ANIMATIONS : GROUNDED_ANIMATIONS);

/** Whether a character has wings that can flap. */
export const hasWings = (look: Look): boolean => paintedLayers(look).some((layer) => layer.flap);

/** Where the head turns to from each way that a body faces. From a side it turns towards whoever looks. */
const GLANCES: Readonly<Record<Direction, readonly Direction[]>> = { up: [], down: ['left', 'right'], left: ['down'], right: ['down'] };
const GLANCE_FRAMES: readonly OfficeFrame[] = DIRECTIONS.flatMap((body) => GLANCES[body].map((direction) => ({ animation: 'idle' as const, direction, step: 0, body })));

function framesOf(animations: readonly OfficeAnimation[]): readonly OfficeFrame[] {
  return animations.flatMap((animation) => {
    const steps = [...new Set<number>(OFFICE_PLAYBACK[animation].steps)];
    return DIRECTIONS.flatMap((direction) => steps.map((step) => ({ animation, direction, step })));
  });
}

const GROUNDED_FRAMES = [...framesOf(GROUNDED_ANIMATIONS), ...GLANCE_FRAMES];
/** Every frame that the office knows. A sheet without wings holds the first of them, so a number means the same in every sheet. */
const ALL_FRAMES = [...GROUNDED_FRAMES, ...framesOf(['flap'])];

/** The frames of the sheet of a person in the office, each one once, in the order of their numbers. */
export const officeFrames = (winged: boolean): readonly OfficeFrame[] => (winged ? ALL_FRAMES : GROUNDED_FRAMES);

const FRAME = CATALOGUE.frame;
/** As many columns as the walk and run cycles have frames, so that each direction of them takes a row. */
const SHEET_COLUMNS = 8;

/** The size of the sheet of a person in the office. */
export const officeSheetArea = (winged: boolean): Area => ({ x: 0, y: 0, width: SHEET_COLUMNS * FRAME, height: Math.ceil(officeFrames(winged).length / SHEET_COLUMNS) * FRAME });

/** The area of a frame in the sheet of the office, which is filled from left to right and top to bottom, as its texture is cut. */
export function officeFrameArea(frame: number): Area {
  return { x: (frame % SHEET_COLUMNS) * FRAME, y: Math.floor(frame / SHEET_COLUMNS) * FRAME, width: FRAME, height: FRAME };
}

/** The number of the frame that shows a step. */
export function officeFrameIndex(animation: OfficeAnimation, direction: Direction, step: number): number {
  const index = ALL_FRAMES.findIndex((frame) => !frame.body && frame.animation === animation && frame.direction === direction && frame.step === step);
  if (index < 0) {throw new Error(`Unknown frame: ${animation} ${step}`);}
  return index;
}

/** The number of the frame that shows a head turned from the way that the body faces. */
export function officeGlanceIndex(body: Direction, head: Direction): number {
  const index = ALL_FRAMES.findIndex((frame) => frame.body === body && frame.direction === head);
  if (index < 0) {throw new Error(`Unknown glance: ${body} ${head}`);}
  return index;
}

/** What a frame shows, by its number. It reads back what `officeFrameIndex` gives. */
export function poseOf(frame: number): OfficeFrame {
  const pose = ALL_FRAMES[frame];
  if (!pose) {throw new Error(`Unknown frame: ${frame}`);}
  return pose;
}
