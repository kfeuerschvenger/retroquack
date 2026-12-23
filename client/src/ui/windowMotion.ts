import type { TargetAndTransition, Variants } from 'motion/react';
import type { ScreenRect } from '../bridge/officeBridge.ts';

/** What a window needs to know to start from, and go back to, its object. */
export interface FlightOrigin {
  /** From the centre of the window to the opening of the object, in CSS pixels. */
  x: number;
  y: number;
  /** The window's size in the object, compared with its open size. */
  scale: number;
}

/** The centre of the opening, as a fraction of the object's height. It fits the top drawer of the cabinet and the rail of the wardrobe. */
const OPENING = 0.24;
/** The window is a little narrower than the object that holds it. */
const SIZE_IN_OBJECT = 0.7;

/** Finds where a window starts, for any size of the browser and of the window. */
export function flightOrigin(object: ScreenRect, viewport: { width: number; height: number }, windowWidth: number): FlightOrigin {
  return {
    x: object.x + object.width / 2 - viewport.width / 2,
    y: object.y + object.height * OPENING - viewport.height / 2,
    scale: (object.width * SIZE_IN_OBJECT) / windowWidth,
  };
}

/** The control points of a cubic Bezier easing curve, as the animation library takes them. */
type Curve = [number, number, number, number];

const curve = ({ x1, y1, x2, y2 }: Record<'x1' | 'y1' | 'x2' | 'y2', number>): Curve => [x1, y1, x2, y2];

/** How the window leaves its object: it rises above the opening, grows a little past its size and tilts, then settles in the centre. */
const LIFT_OUT = {
  /** How far above the opening the window rises, in CSS pixels. */
  rise: 46,
  /** The size it reaches at the top of the rise, as a multiple of its size in the object. */
  swell: 1.25,
  /** The tilt at the top of the rise, in degrees. */
  tilt: -5,
  /** Where the top of the rise falls in the flight, from 0 to 1. */
  peak: 0.3,
  /** The settling leg eases out quickly and lands softly. */
  settle: curve({ x1: 0.2, y1: 0.9, x2: 0.25, y2: 1 }),
};

/** How the window goes back: it lifts slightly, then drops into the opening and fades. */
const FILE_AWAY = {
  rise: 40,
  swell: 1.2,
  /** Where the top of the lift falls in the flight, from 0 to 1. */
  peak: 0.72,
  /** The drop eases in after a slow start. */
  drop: curve({ x1: 0.5, y1: 0, x2: 0.3, y2: 1 }),
};

/**
 * The flight of a window. Opening lifts it out of its object before it travels to the centre, and closing sends it back. The first keyframe is always the current value, so either can start halfway through the other.
 */
export const FLIGHT: Variants = {
  filed: ({ x, y, scale }: FlightOrigin) => ({ x, y, scale, rotate: 0, opacity: 0 }),
  open: ({ x, y, scale }: FlightOrigin) => ({
    x: [null, x, 0],
    y: [null, y - LIFT_OUT.rise, 0],
    scale: [null, scale * LIFT_OUT.swell, 1],
    rotate: [null, LIFT_OUT.tilt, 0],
    opacity: 1,
    transition: { duration: 0.62, times: [0, LIFT_OUT.peak, 1], ease: ['easeOut', LIFT_OUT.settle], opacity: { duration: 0.08 } },
  }),
  filing: ({ x, y, scale }: FlightOrigin) => ({
    x: [null, x, x],
    y: [null, y - FILE_AWAY.rise, y],
    scale: [null, scale * FILE_AWAY.swell, scale],
    rotate: [null, 4, 0],
    opacity: [null, 1, 0],
    transition: { duration: 0.5, delay: 0.12, times: [0, FILE_AWAY.peak, 1], ease: [FILE_AWAY.drop, 'easeIn'] },
  }),
};

/** The cover swings open once the window is near the centre, and shuts before it leaves. */
export const COVER: Variants = {
  filed: { rotateY: 0, opacity: 1 },
  open: { rotateY: -112, opacity: [null, 1, 0], transition: { delay: 0.42, duration: 0.42, ease: 'easeInOut' } },
  filing: { rotateY: 0, opacity: 1, transition: { duration: 0.18, ease: 'easeOut' } },
};

/** The version for when movement is reduced. */
export const FADE: Variants = {
  filed: { opacity: 0 },
  open: { opacity: 1, transition: { duration: 0.15 } },
  filing: { opacity: 0, transition: { duration: 0.12 } },
};

/** How a window leaves when what it did shows somewhere else: it flies into that place, only fades, or is simply gone. */
export type Landing = FlightOrigin | 'fade' | 'cut';

/** Picks how a window leaves for a place. Without a place to go to it is simply gone, and with movement reduced it fades. */
export function landingOn(window: ScreenRect | null, target: ScreenRect | null, still: boolean): Landing {
  if (!window || !target || window.width === 0) {return 'cut';}
  if (still) {return 'fade';}
  return {
    x: target.x + target.width / 2 - (window.x + window.width / 2),
    y: target.y + target.height / 2 - (window.y + window.height / 2),
    scale: target.width / window.width,
  };
}

/** How long the backdrop takes to clear, in seconds. */
const BACKDROP_FADE_S = 0.2;
/** Where a window that flies into its place starts to fade, from 0 to 1. */
const LANDING_FADE_FROM = 0.75;

/** The backdrop of a window that leaves. It stops taking the pointer at once, so that the office is free while the window is still flying. */
export const BACKDROP: Variants = {
  exit: (landing: Landing): TargetAndTransition => ({ opacity: 0, pointerEvents: 'none', transition: { duration: landing === 'cut' ? 0 : BACKDROP_FADE_S } }),
};

/** The exit of a window, for each way of leaving. */
export const LANDING: Variants = {
  exit: (landing: Landing): TargetAndTransition => {
    if (landing === 'cut') {return { opacity: 0, transition: { duration: 0 } };}
    if (landing === 'fade') {return { opacity: 0, transition: { duration: 0.12 } };}
    const { x, y, scale } = landing;
    return { x, y, scale, opacity: [1, 1, 0], transition: { duration: 0.45, times: [0, LANDING_FADE_FROM, 1], ease: FILE_AWAY.drop, opacity: { duration: 0.45, times: [0, LANDING_FADE_FROM, 1] } } };
  },
};
