import type { Variants } from 'motion/react';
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

/**
 * The flight of a window. Opening lifts it out of its object before it travels to the centre, and closing sends it back. The first keyframe is always the current value, so either can start halfway through the other.
 */
export const FLIGHT: Variants = {
  filed: ({ x, y, scale }: FlightOrigin) => ({ x, y, scale, rotate: 0, opacity: 0 }),
  open: ({ x, y, scale }: FlightOrigin) => ({
    x: [null, x, 0],
    y: [null, y - 46, 0],
    scale: [null, scale * 1.25, 1],
    rotate: [null, -5, 0],
    opacity: 1,
    transition: { duration: 0.62, times: [0, 0.3, 1], ease: ['easeOut', [0.2, 0.9, 0.25, 1]], opacity: { duration: 0.08 } },
  }),
  filing: ({ x, y, scale }: FlightOrigin) => ({
    x: [null, x, x],
    y: [null, y - 40, y],
    scale: [null, scale * 1.2, scale],
    rotate: [null, 4, 0],
    opacity: [null, 1, 0],
    transition: { duration: 0.5, delay: 0.12, times: [0, 0.72, 1], ease: [[0.5, 0, 0.3, 1], 'easeIn'] },
  }),
};

/** The cover swings open once the window is near the centre, and shuts before it leaves. */
export const COVER: Variants = {
  filed: { rotateY: 0, opacity: 1 },
  open: { rotateY: -112, opacity: [null, 1, 0], transition: { delay: 0.42, duration: 0.42, ease: 'easeInOut' } },
  filing: { rotateY: 0, opacity: 1, transition: { duration: 0.18, ease: 'easeOut' } },
};

/** The version for people who asked their system for less motion. */
export const FADE: Variants = {
  filed: { opacity: 0 },
  open: { opacity: 1, transition: { duration: 0.15 } },
  filing: { opacity: 0, transition: { duration: 0.12 } },
};
