import type { Variants } from 'motion/react';
import type { ScreenRect } from '../bridge/officeBridge.ts';

/** What the folder needs to know to start from, and go back to, the drawer. */
export interface FolderOrigin {
  /** From the centre of the window to the top drawer, in CSS pixels. */
  x: number;
  y: number;
  /** The folder's size in the drawer, compared with its open size. */
  scale: number;
}

/** The centre of the open drawer, as a fraction of the cabinet's height. */
const DRAWER = 0.24;
/** The folder is a little narrower than the cabinet that holds it. */
const FOLDER_IN_CABINET = 0.7;

/** Finds where the folder starts, for any window size and any folder width. */
export function folderOrigin(cabinet: ScreenRect, viewport: { width: number; height: number }, folderWidth: number): FolderOrigin {
  return {
    x: cabinet.x + cabinet.width / 2 - viewport.width / 2,
    y: cabinet.y + cabinet.height * DRAWER - viewport.height / 2,
    scale: (cabinet.width * FOLDER_IN_CABINET) / folderWidth,
  };
}

/**
 * The flight of the folder. Opening lifts it out of the drawer before it travels to the centre, and closing sends it back. The first keyframe is always the current value, so either can start halfway through the other.
 */
export const FLIGHT: Variants = {
  filed: ({ x, y, scale }: FolderOrigin) => ({ x, y, scale, rotate: 0, opacity: 0 }),
  open: ({ x, y, scale }: FolderOrigin) => ({
    x: [null, x, 0],
    y: [null, y - 46, 0],
    scale: [null, scale * 1.25, 1],
    rotate: [null, -5, 0],
    opacity: 1,
    transition: { duration: 0.62, times: [0, 0.3, 1], ease: ['easeOut', [0.2, 0.9, 0.25, 1]], opacity: { duration: 0.08 } },
  }),
  filing: ({ x, y, scale }: FolderOrigin) => ({
    x: [null, x, x],
    y: [null, y - 40, y],
    scale: [null, scale * 1.2, scale],
    rotate: [null, 4, 0],
    opacity: [null, 1, 0],
    transition: { duration: 0.5, delay: 0.12, times: [0, 0.72, 1], ease: [[0.5, 0, 0.3, 1], 'easeIn'] },
  }),
};

/** The cover swings open once the folder is near the centre, and shuts before it leaves. */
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
