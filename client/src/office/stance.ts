import type { OfficeAnimation } from './officeSheet.ts';

/** The cups of coffee from which a person who moves on foot runs. */
export const RUNNING_CUPS = 2;

export interface Posture {
  /** The cups of coffee that still work. */
  cups: number;
  /** Whether the person sits on the chair. */
  seated: boolean;
  /** Whether the person is drawn over the floor, as in low gravity. */
  floating: boolean;
  /** Whether the person changes place. */
  moving: boolean;
}

/**
 * The animation of a person in the office. The rider of the chair stays seated whatever else happens. Whoever floats and moves runs at any number of cups, so that they seem to run as hard as they can and get nowhere, since floating adds no speed.
 */
export function stanceOf({ cups, seated, floating, moving }: Posture): OfficeAnimation {
  if (seated) {return 'sit';}
  if (!moving) {return 'idle';}
  return floating || cups >= RUNNING_CUPS ? 'run' : 'walk';
}
